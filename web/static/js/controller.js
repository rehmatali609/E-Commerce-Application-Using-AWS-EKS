/*
 * Robot Shop storefront (AngularJS 1.8, vendored in /vendor).
 *
 * Every call goes through the nginx proxy in front of the microservices:
 *   /api/catalogue  products, categories, search      (Node.js + MongoDB)
 *   /api/user       ids, login, register, history     (Node.js + MongoDB + Redis)
 *   /api/cart       cart in Redis                      (Node.js + Redis)
 *   /api/shipping   countries, cities, quotes          (Java + MySQL)
 *   /api/ratings    product ratings                    (PHP + MySQL)
 *   /api/payment    places the order                   (Python + RabbitMQ)
 */
(function(angular) {
    'use strict';

    var STORAGE_KEY = 'robotshop.session.v1';
    var SHIP_SKU = 'SHIP';

    var robotshop = angular.module('robotshop', ['ngRoute']);

    // ------------------------------------------------------------------ routes
    robotshop.config(['$routeProvider', function($routeProvider) {
        $routeProvider
            .when('/',               { templateUrl: 'splash.html',   controller: 'homeform',     title: 'Home' })
            .when('/shop',           { templateUrl: 'shop.html',     controller: 'shopform',     title: 'Shop' })
            .when('/shop/:category', { templateUrl: 'shop.html',     controller: 'shopform',     title: 'Shop' })
            .when('/search/:text',   { templateUrl: 'search.html',   controller: 'searchform',   title: 'Search' })
            .when('/product/:sku',   { templateUrl: 'product.html',  controller: 'productform',  title: 'Product' })
            .when('/login',          { templateUrl: 'login.html',    controller: 'loginform',    title: 'Account' })
            .when('/cart',           { templateUrl: 'cart.html',     controller: 'cartform',     title: 'Cart' })
            .when('/shipping',       { templateUrl: 'shipping.html', controller: 'shipform',     title: 'Shipping' })
            .when('/payment',        { templateUrl: 'payment.html',  controller: 'paymentform',  title: 'Payment' })
            .when('/status',         { templateUrl: 'status.html',   controller: 'statusform',   title: 'System status' })
            .when('/about',          { templateUrl: 'about.html',    controller: 'aboutform',    title: 'Architecture' })
            .otherwise({ redirectTo: '/' });
    }]);

    robotshop.run(['$rootScope', '$window', function($rootScope, $window) {
        $rootScope.$on('$routeChangeSuccess', function(event, next) {
            var title = next && next.$$route && next.$$route.title;
            $window.document.title = (title && title !== 'Home' ? title + ' · ' : '') + 'Robot Shop';
            $window.scrollTo(0, 0);
            // Instana EUM, only present when the web image is started with an EUM key
            if(typeof ineum !== 'undefined') {
                ineum('page', next.loadedTemplateUrl);
            }
        });
    }]);

    robotshop.filter('encodeURIComponent', ['$window', function($window) {
        return $window.encodeURIComponent;
    }]);

    // ------------------------------------------------------------------ toasts
    robotshop.factory('toasts', ['$timeout', function($timeout) {
        var seq = 0;
        var svc = { list: [] };
        svc.show = function(text, type, link) {
            var t = { id: ++seq, text: text, type: type || 'ok', link: link };
            svc.list.push(t);
            if(svc.list.length > 3) { svc.list.shift(); }
            $timeout(function() {
                var i = svc.list.indexOf(t);
                if(i >= 0) { svc.list.splice(i, 1); }
            }, 3800);
        };
        svc.error = function(text) { svc.show(text, 'error'); };
        return svc;
    }]);

    // ------------------------------------------------------------- session/cart
    // Keeps the session id (the Redis cart key) and the signed-in user across
    // page reloads, so a refresh no longer throws the cart away.
    robotshop.factory('session', ['$http', '$q', '$window', function($http, $q, $window) {
        var s = {
            uniqueid: '',
            user: {},
            cart: emptyCart()
        };

        function emptyCart() { return { total: 0, tax: 0, items: [] }; }

        function persist() {
            try {
                $window.localStorage.setItem(STORAGE_KEY, angular.toJson({ uniqueid: s.uniqueid, user: s.user }));
            } catch(e) { /* private mode: keep it in memory only */ }
        }

        function restore() {
            try {
                var saved = angular.fromJson($window.localStorage.getItem(STORAGE_KEY));
                if(saved && saved.uniqueid) {
                    s.uniqueid = saved.uniqueid;
                    s.user = saved.user || {};
                    return true;
                }
            } catch(e) { /* ignore broken storage */ }
            return false;
        }

        function newAnonymousId() {
            return $http.get('/api/user/uniqueid').then(function(res) {
                s.uniqueid = res.data.uuid;
                s.user = {};
                persist();
                if(typeof ineum !== 'undefined') {
                    ineum('user', s.uniqueid);
                    ineum('meta', 'environment', 'production');
                }
                return s.uniqueid;
            });
        }

        s.setCart = function(cart) {
            s.cart = cart && cart.items ? cart : emptyCart();
            return s.cart;
        };

        s.loadCart = function() {
            return $http.get('/api/cart/cart/' + encodeURIComponent(s.uniqueid)).then(function(res) {
                return s.setCart(res.data);
            }, function(e) {
                if(e.status === 404) { return s.setCart(null); }   // no cart yet
                return $q.reject(e);
            });
        };

        s.add = function(sku, qty) {
            return s.ready.then(function() {
                return $http.get('/api/cart/add/' + encodeURIComponent(s.uniqueid) + '/' + encodeURIComponent(sku) + '/' + qty);
            }).then(function(res) { return s.setCart(res.data); });
        };

        s.update = function(sku, qty) {
            return $http.get('/api/cart/update/' + encodeURIComponent(s.uniqueid) + '/' + encodeURIComponent(sku) + '/' + qty)
                .then(function(res) { return s.setCart(res.data); });
        };

        // products only, without the shipping line the checkout adds
        s.items = function() {
            return (s.cart.items || []).filter(function(i) { return i.sku !== SHIP_SKU; });
        };
        s.shipping = function() {
            var line = (s.cart.items || []).filter(function(i) { return i.sku === SHIP_SKU; })[0];
            return line ? line.subtotal : 0;
        };
        s.count = function() {
            return s.items().reduce(function(n, i) { return n + i.qty; }, 0);
        };
        s.goodsTotal = function() {
            return (s.cart.total || 0) - s.shipping();
        };

        // after login/register the anonymous cart is moved to the user's name
        s.signIn = function(user) {
            var oldId = s.uniqueid;
            s.user = { name: user.name, email: user.email };
            s.uniqueid = user.name;
            persist();
            if(typeof ineum !== 'undefined') { ineum('user', user.name, user.name, user.email); }
            var move = (oldId && oldId !== user.name)
                ? $http.get('/api/cart/rename/' + encodeURIComponent(oldId) + '/' + encodeURIComponent(user.name)).catch(angular.noop) // 404 = nothing to move
                : $q.resolve();
            return move.then(s.loadCart).catch(angular.noop);
        };

        s.signOut = function() {
            s.setCart(null);
            return newAnonymousId();
        };

        s.ready = (restore() ? $q.resolve(s.uniqueid) : newAnonymousId());
        s.ready.then(s.loadCart).catch(function(e) { console.log('session init', e); });

        return s;
    }]);

    // -------------------------------------------------------- catalogue cache
    robotshop.factory('shop', ['$http', '$q', function($http, $q) {
        var svc = { categories: [], products: [], ratings: {} };
        var loading = null;

        svc.loadCategories = function() {
            return $http.get('/api/catalogue/categories').then(function(res) {
                svc.categories = res.data;
                return res.data;
            });
        };

        svc.loadProducts = function(force) {
            if(!loading || force) {
                loading = $http.get('/api/catalogue/products').then(function(res) {
                    svc.products = res.data;
                    return res.data;
                }, function(e) { loading = null; return $q.reject(e); });
            }
            return loading;
        };

        svc.rating = function(sku, force) {
            if(!svc.ratings[sku] || force) {
                svc.ratings[sku] = svc.ratings[sku] || { avg_rating: 0, rating_count: 0 };
                $http.get('/api/ratings/api/fetch/' + encodeURIComponent(sku)).then(function(res) {
                    angular.extend(svc.ratings[sku], res.data);
                }).catch(angular.noop);
            }
            return svc.ratings[sku];
        };

        svc.loadRatings = function(products) {
            products.forEach(function(p) { svc.rating(p.sku); });
        };

        svc.inCategory = function(cat) {
            return svc.products.filter(function(p) { return (p.categories || []).indexOf(cat) >= 0; });
        };

        svc.loadCategories().catch(angular.noop);
        return svc;
    }]);

    // ------------------------------------------------------- shared components
    // <stars value="4.2" count="12"></stars>  read-only star rating
    robotshop.directive('stars', function() {
        return {
            restrict: 'E',
            scope: { value: '<', count: '<?' },
            template:
                '<span class="stars" role="img" aria-label="{{ (value || 0) | number:1 }} out of 5 stars">' +
                  '<span class="stars__track">★★★★★<span class="stars__fill" ng-style="{ width: ((value || 0) / 5 * 100) + \'%\' }">★★★★★</span></span>' +
                  '<span class="stars__label" ng-if="count !== undefined">' +
                    '<span ng-if="count > 0">{{ value | number:1 }} <span class="muted">({{ count }})</span></span>' +
                    '<span ng-if="!count" class="muted">No reviews yet</span>' +
                  '</span>' +
                '</span>'
        };
    });

    // <product-card product="p"></product-card>
    robotshop.directive('productCard', ['session', 'shop', 'toasts', function(session, shop, toasts) {
        return {
            restrict: 'E',
            scope: { product: '<' },
            template:
                '<article class="pcard" ng-class="{ \'pcard--out\': product.instock == 0 }">' +
                  '<a class="pcard__media" href="#!/product/{{ product.sku | encodeURIComponent }}">' +
                    '<img ng-src="/images/{{ product.sku }}.png" alt="{{ product.name }}" loading="lazy">' +
                    '<span class="cornerbtn" aria-hidden="true"><svg class="ico"><use href="#i-up"/></svg></span>' +
                    '<span class="badge badge--out" ng-if="product.instock == 0">Sold out</span>' +
                    '<span class="badge badge--low" ng-if="product.instock > 0 && product.instock <= 5">Only {{ product.instock }} left</span>' +
                  '</a>' +
                  '<div class="pcard__body">' +
                    '<div class="pcard__cat">{{ product.categories[0] }}</div>' +
                    '<h3 class="pcard__title"><a href="#!/product/{{ product.sku | encodeURIComponent }}">{{ product.name }}</a></h3>' +
                    '<p class="pcard__desc">{{ product.description }}</p>' +
                    '<stars value="rating.avg_rating" count="rating.rating_count"></stars>' +
                    '<div class="pcard__foot">' +
                      '<span class="price">&euro;{{ product.price | number:2 }}</span>' +
                      '<button type="button" class="btn btn--primary btn--sm" ng-disabled="product.instock == 0 || busy" ng-click="add()" aria-label="Add {{ product.name }} to cart">' +
                        '<svg class="ico"><use href="#i-plus"/></svg><span>{{ product.instock == 0 ? \'Sold out\' : \'Add\' }}</span>' +
                      '</button>' +
                    '</div>' +
                  '</div>' +
                '</article>',
            link: function(scope) {
                scope.$watch('product.sku', function(sku) {
                    if(sku) { scope.rating = shop.rating(sku); }
                });
                scope.add = function() {
                    scope.busy = true;
                    session.add(scope.product.sku, 1).then(function() {
                        toasts.show(scope.product.name + ' added to your cart', 'ok', { href: '#!/cart', text: 'View cart' });
                    }).catch(function() {
                        toasts.error('Could not add ' + scope.product.name + ' to the cart');
                    }).finally(function() { scope.busy = false; });
                };
            }
        };
    }]);

    // <checkout-steps current="2"></checkout-steps>
    robotshop.directive('checkoutSteps', function() {
        return {
            restrict: 'E',
            scope: { current: '@' },
            template:
                '<ol class="steps">' +
                  '<li ng-repeat="s in steps" ng-class="{ done: $index + 1 < +current, active: $index + 1 == +current }">' +
                    '<span class="steps__dot"><svg class="ico" ng-if="$index + 1 < +current"><use href="#i-check"/></svg><span ng-if="$index + 1 >= +current">{{ $index + 1 }}</span></span>' +
                    '<span class="steps__label">{{ s }}</span>' +
                  '</li>' +
                '</ol>',
            link: function(scope) { scope.steps = ['Cart', 'Shipping', 'Payment', 'Done']; }
        };
    });

    // ------------------------------------------------------------- app shell
    robotshop.controller('shell', ['$scope', '$location', '$window', '$timeout', 'session', 'shop', 'toasts',
        function($scope, $location, $window, $timeout, session, shop, toasts) {
        $scope.session = session;
        $scope.shop = shop;
        $scope.toasts = toasts;
        $scope.data = { searchText: '' };
        $scope.ui = { navOpen: false, scrolled: false, bump: false };
        $scope.year = new Date().getFullYear();

        $scope.cartCount = session.count;
        $scope.cartTotal = session.goodsTotal;

        $scope.search = function() {
            var text = ($scope.data.searchText || '').trim();
            if(text) {
                $location.url('/search/' + encodeURIComponent(text));
                $scope.data.searchText = '';
                $scope.ui.navOpen = false;
            }
        };

        $scope.isActive = function(path) {
            var p = $location.path();
            return path === '/' ? p === '/' : p.indexOf(path) === 0;
        };

        $scope.signOut = function() {
            session.signOut().then(function() {
                toasts.show('You have signed out');
                $location.url('/');
            });
        };

        $scope.focusMain = function() {
            var m = $window.document.getElementById('main');
            if(m) { m.focus(); }
        };

        $scope.$on('$routeChangeStart', function() { $scope.ui.navOpen = false; });

        // little bounce on the cart badge whenever the item count changes
        $scope.$watch(session.count, function(n, o) {
            if(n !== o) {
                $scope.ui.bump = true;
                $timeout(function() { $scope.ui.bump = false; }, 400);
            }
        });

        angular.element($window).on('scroll', function() {
            var s = $window.scrollY > 8;
            if(s !== $scope.ui.scrolled) { $scope.$applyAsync(function() { $scope.ui.scrolled = s; }); }
        });
    }]);

    // ------------------------------------------------------------------ home
    robotshop.controller('homeform', ['$scope', '$http', '$interval', '$timeout', '$q', 'shop', function($scope, $http, $interval, $timeout, $q, shop) {
        $scope.shop = shop;
        $scope.data = {
            featured: [], heroes: [], more: [], heroIdx: 0, swap: false,
            loading: true, error: false, paused: false,
            spotlight: null, spotlightLabel: 'Top rated',
            health: { up: 0, total: 6, checked: false, list: [] }
        };

        $scope.categoryCount = function(cat) { return shop.inCategory(cat).length; };

        // ---- hero carousel
        $scope.hero = function() { return $scope.data.heroes[$scope.data.heroIdx]; };
        $scope.go = function(i) {
            var n = $scope.data.heroes.length;
            if(!n) { return; }
            $scope.data.swap = true;
            $timeout(function() {
                $scope.data.heroIdx = (i + n) % n;
                $scope.data.swap = false;
            }, 180);
        };
        $scope.next = function() { $scope.go($scope.data.heroIdx + 1); };
        $scope.prev = function() { $scope.go($scope.data.heroIdx - 1); };
        $scope.pause = function(p) { $scope.data.paused = p; };
        var rotate = $interval(function() {
            if(!$scope.data.paused) { $scope.next(); }
        }, 6000);
        $scope.$on('$destroy', function() { $interval.cancel(rotate); });

        // ---- spotlight: best-rated robot once ratings arrive, else the newest in stock
        function pickSpotlight(products) {
            var rated = products.filter(function(p) { return (shop.ratings[p.sku] || {}).rating_count > 0; })
                .sort(function(a, b) { return shop.ratings[b.sku].avg_rating - shop.ratings[a.sku].avg_rating; });
            if(rated.length) {
                $scope.data.spotlight = rated[0];
                $scope.data.spotlightLabel = 'Top rated · ' + shop.ratings[rated[0].sku].avg_rating.toFixed(1) + ' ★';
            } else if(!$scope.data.spotlight) {
                $scope.data.spotlight = products.filter(function(p) { return p.instock > 0; }).slice(-1)[0] || products[0];
                $scope.data.spotlightLabel = 'Staff pick';
            }
        }

        // ---- live health of the microservices for the status tile
        var checks = [
            { name: 'catalogue', path: '/api/catalogue/health' },
            { name: 'user',      path: '/api/user/health' },
            { name: 'cart',      path: '/api/cart/health' },
            { name: 'shipping',  path: '/api/shipping/health' },
            { name: 'ratings',   path: '/api/ratings/_health' },
            { name: 'payment',   path: '/api/payment/health' }
        ];
        $q.all(checks.map(function(c) {
            return $http.get(c.path, { transformResponse: angular.identity }).then(function() { return { name: c.name, ok: true }; },
                function() { return { name: c.name, ok: false }; });
        })).then(function(list) {
            $scope.data.health = {
                list: list,
                up: list.filter(function(s) { return s.ok; }).length,
                total: list.length,
                checked: true
            };
        });

        shop.loadProducts().then(function(products) {
            var byValue = products.slice().sort(function(a, b) {
                return (b.instock > 0) - (a.instock > 0) || b.price - a.price;
            });
            $scope.data.featured = byValue.slice(0, 8);
            $scope.data.heroes = byValue.filter(function(p) { return p.instock > 0; }).slice(0, 5);
            $scope.data.more = byValue.slice(5, 8);
            $scope.data.total = products.length;
            shop.loadRatings(products);
            pickSpotlight(products);
            $scope.$watch(function() { return shop.ratings; }, function() { pickSpotlight(products); }, true);
        }).catch(function() {
            $scope.data.error = true;
        }).finally(function() { $scope.data.loading = false; });
    }]);

    // ------------------------------------------------------------------ shop
    robotshop.controller('shopform', ['$scope', '$routeParams', 'shop', function($scope, $routeParams, shop) {
        $scope.shop = shop;
        $scope.data = {
            category: $routeParams.category || '',
            sort: 'featured',
            inStockOnly: false,
            loading: true,
            error: false,
            maxPrice: null
        };
        $scope.sorts = [
            { id: 'featured',   label: 'Featured' },
            { id: 'price-asc',  label: 'Price: low to high' },
            { id: 'price-desc', label: 'Price: high to low' },
            { id: 'rating',     label: 'Top rated' },
            { id: 'name',       label: 'Name A to Z' }
        ];

        $scope.visible = function() {
            var list = shop.products.filter(function(p) {
                if($scope.data.category && (p.categories || []).indexOf($scope.data.category) < 0) { return false; }
                if($scope.data.inStockOnly && p.instock == 0) { return false; }
                return true;
            });
            var r = function(p) { return (shop.ratings[p.sku] || {}).avg_rating || 0; };
            var cmp = {
                'featured':   function(a, b) { return (b.instock > 0) - (a.instock > 0) || r(b) - r(a); },
                'price-asc':  function(a, b) { return a.price - b.price; },
                'price-desc': function(a, b) { return b.price - a.price; },
                'rating':     function(a, b) { return r(b) - r(a); },
                'name':       function(a, b) { return a.name.localeCompare(b.name); }
            }[$scope.data.sort];
            return list.sort(cmp);
        };

        shop.loadProducts().then(shop.loadRatings).catch(function() {
            $scope.data.error = true;
        }).finally(function() { $scope.data.loading = false; });
    }]);

    // ---------------------------------------------------------------- search
    robotshop.controller('searchform', ['$scope', '$http', '$routeParams', function($scope, $http, $routeParams) {
        $scope.data = { text: $routeParams.text, searchResults: [], loading: true };

        if($scope.data.text) {
            $http.get('/api/catalogue/search/' + encodeURIComponent($scope.data.text)).then(function(res) {
                $scope.data.searchResults = res.data || [];
            }).catch(function(e) {
                console.log('search', e);
            }).finally(function() { $scope.data.loading = false; });
        } else {
            $scope.data.loading = false;
        }
    }]);

    // --------------------------------------------------------------- product
    robotshop.controller('productform', ['$scope', '$http', '$routeParams', '$location', 'session', 'shop', 'toasts',
        function($scope, $http, $routeParams, $location, session, shop, toasts) {
        var sku = $routeParams.sku;
        $scope.data = { product: null, quantity: 1, loading: true, notFound: false, hover: 0, voted: 0, busy: false };
        $scope.rating = shop.rating(sku, true);

        $scope.maxQty = function() {
            var p = $scope.data.product;
            return p ? Math.max(1, Math.min(10, p.instock)) : 1;
        };
        $scope.step = function(d) {
            $scope.data.quantity = Math.min($scope.maxQty(), Math.max(1, $scope.data.quantity + d));
        };

        function add() {
            $scope.data.busy = true;
            return session.add(sku, $scope.data.quantity).then(function() {
                toasts.show($scope.data.quantity + ' × ' + $scope.data.product.name + ' added to your cart', 'ok', { href: '#!/cart', text: 'View cart' });
            }).catch(function(e) {
                toasts.error('Could not add to cart (' + (e.status || 'network') + ')');
                throw e;
            }).finally(function() { $scope.data.busy = false; });
        }

        $scope.addToCart = function() { add().catch(angular.noop); };
        $scope.buyNow = function() { add().then(function() { $location.url('/cart'); }).catch(angular.noop); };

        $scope.rateProduct = function(score) {
            $http.put('/api/ratings/api/rate/' + encodeURIComponent(sku) + '/' + score).then(function() {
                $scope.data.voted = score;
                toasts.show('Thanks! You rated this ' + score + ' out of 5');
                shop.rating(sku, true);
            }).catch(function() { toasts.error('Could not save your rating'); });
        };

        $http.get('/api/catalogue/product/' + encodeURIComponent(sku)).then(function(res) {
            $scope.data.product = res.data;
            if(res.data.instock == 0) { $scope.data.quantity = 0; }
            return shop.loadProducts();
        }).then(function() {
            var cat = ($scope.data.product.categories || [])[0];
            $scope.data.related = shop.inCategory(cat).filter(function(p) { return p.sku !== sku; }).slice(0, 4);
        }).catch(function(e) {
            if(e && e.status === 404) { $scope.data.notFound = true; }
        }).finally(function() { $scope.data.loading = false; });
    }]);

    // ------------------------------------------------------------------ cart
    robotshop.controller('cartform', ['$scope', '$location', 'session', 'toasts', function($scope, $location, session, toasts) {
        $scope.session = session;
        $scope.data = { loading: true, pending: {} };

        $scope.items = session.items;

        $scope.change = function(item, qty) {
            qty = Math.max(0, Math.min(10, qty));
            $scope.data.pending[item.sku] = true;
            session.update(item.sku, qty).then(function() {
                if(qty === 0) { toasts.show(item.name + ' removed from your cart'); }
            }).catch(function() {
                toasts.error('Could not update the cart');
            }).finally(function() { delete $scope.data.pending[item.sku]; });
        };

        $scope.unitPrice = function(item) { return item.price !== undefined ? item.price : item.subtotal / item.qty; };

        $scope.buy = function() { $location.url('/shipping'); };

        // a shipping line left over from an abandoned checkout is removed here,
        // the shipping page adds a fresh quote
        session.ready.then(session.loadCart).then(function(cart) {
            if(session.shipping() > 0 || (cart.items || []).some(function(i) { return i.sku === SHIP_SKU; })) {
                return session.update(SHIP_SKU, 0);
            }
        }).catch(function(e) {
            console.log('cart', e);
        }).finally(function() { $scope.data.loading = false; });
    }]);

    // -------------------------------------------------------------- shipping
    robotshop.controller('shipform', ['$scope', '$http', '$location', '$window', 'session', 'toasts',
        function($scope, $http, $location, $window, session, toasts) {
        $scope.session = session;
        $scope.data = {
            countries: [],
            selectedCountry: '',
            selectedLocation: '',
            disableCity: true,
            disableCalc: true,
            calculating: false,
            confirming: false,
            shipping: ''
        };

        var autoLocation;   // the autoComplete widget
        var placeName = ''; // the city the user picked
        var uuid;           // its id in the shipping database

        $scope.calcShipping = function() {
            $scope.data.calculating = true;
            $http.get('/api/shipping/calc/' + uuid).then(function(res) {
                $scope.data.shipping = res.data;
                $scope.data.shipping.location = $scope.data.selectedCountry.name + ' ' + placeName;
            }).catch(function() {
                toasts.error('Could not calculate shipping, please try again');
            }).finally(function() { $scope.data.calculating = false; });
        };

        $scope.confirmShipping = function() {
            $scope.data.confirming = true;
            $http.post('/api/shipping/confirm/' + encodeURIComponent(session.uniqueid), $scope.data.shipping).then(function(res) {
                session.setCart(res.data);
                $location.url('/payment');
            }).catch(function() {
                toasts.error('Could not confirm shipping');
            }).finally(function() { $scope.data.confirming = false; });
        };

        $scope.countryChanged = function() {
            $scope.data.disableCity = !$scope.data.selectedCountry;
            $scope.data.selectedLocation = '';
            $scope.data.disableCalc = true;
            $scope.data.shipping = '';
            $window.setTimeout(function() {
                var el = $window.document.getElementById('location');
                if(el) { el.focus(); }
            }, 0);
        };

        function escapeHtml(s) {
            return String(s).replace(/[&<>"']/g, function(c) {
                return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
            });
        }

        function buildauto() {
            autoLocation = new autoComplete({
                selector: 'input[id=location]',
                source: function(term, suggest) {
                    $scope.$applyAsync(function() { $scope.data.disableCalc = true; });
                    $http.get('/api/shipping/match/' + $scope.data.selectedCountry.code + '/' + encodeURIComponent(term)).then(function(res) {
                        suggest(res.data);
                    }).catch(function(e) { console.log('match', e); });
                },
                renderItem: function(item) {
                    return '<div class="autocomplete-suggestion" loc-uuid="' + escapeHtml(item.uuid) + '" data-val="' + escapeHtml(item.name) + '">' +
                        '<svg class="ico"><use href="#i-pin"/></svg>' + escapeHtml(item.name) + '</div>';
                },
                onSelect: function(e, term, item) {
                    uuid = item.getAttribute('loc-uuid');
                    placeName = item.getAttribute('data-val');
                    $scope.$apply(function() {
                        $scope.data.selectedLocation = placeName;
                        $scope.data.disableCalc = false;
                        $scope.data.shipping = '';
                    });
                    $scope.calcShipping();
                }
            });
        }

        $scope.$on('$destroy', function() {
            if(autoLocation && autoLocation.destroy) { autoLocation.destroy(); }
        });

        session.ready.then(session.loadCart).then(function() {
            if(session.count() === 0) { $location.url('/cart'); }
        }).catch(angular.noop);

        $http.get('/api/shipping/codes').then(function(res) {
            $scope.data.countries = res.data;
        }).catch(function() { toasts.error('Could not load the list of countries'); });

        buildauto();
    }]);

    // --------------------------------------------------------------- payment
    robotshop.controller('paymentform', ['$scope', '$http', 'session', 'toasts', function($scope, $http, session, toasts) {
        $scope.session = session;
        $scope.data = { paying: false, done: false, orderid: '', error: '' };

        $scope.pay = function() {
            $scope.data.paying = true;
            $scope.data.error = '';
            $http.post('/api/payment/pay/' + encodeURIComponent(session.uniqueid), session.cart).then(function(res) {
                $scope.data.orderid = res.data.orderid;
                $scope.data.done = true;
                session.setCart(null);
                toasts.show('Order ' + res.data.orderid + ' placed');
            }).catch(function(e) {
                $scope.data.error = 'We could not place your order' + (e.status ? ' (error ' + e.status + ')' : '') + '. Please try again.';
            }).finally(function() { $scope.data.paying = false; });
        };
    }]);

    // ------------------------------------------------------- login / account
    robotshop.controller('loginform', ['$scope', '$http', 'session', 'toasts', function($scope, $http, session, toasts) {
        $scope.session = session;
        $scope.data = {
            tab: 'login',
            name: '', email: '', password: '', password2: '',
            message: '', busy: false,
            orderHistory: null
        };

        function failed(e) {
            var msg = (e && typeof e.data === 'string' && e.data) || 'Something went wrong';
            $scope.data.message = msg.charAt(0).toUpperCase() + msg.slice(1);
            $scope.data.password = $scope.data.password2 = '';
        }

        $scope.switchTab = function(tab) {
            $scope.data.tab = tab;
            $scope.data.message = '';
        };

        $scope.login = function() {
            $scope.data.message = '';
            if(!$scope.data.name || !$scope.data.password) {
                $scope.data.message = 'Enter your user name and password';
                return;
            }
            $scope.data.busy = true;
            $http.post('/api/user/login', { name: $scope.data.name.trim(), password: $scope.data.password }).then(function(res) {
                $scope.data.password = '';
                return session.signIn(res.data).then(function() {
                    toasts.show('Welcome back, ' + res.data.name);
                    loadHistory();
                });
            }).catch(failed).finally(function() { $scope.data.busy = false; });
        };

        $scope.register = function() {
            var d = $scope.data;
            d.message = '';
            d.name = d.name.trim();
            d.email = (d.email || '').trim();
            if(!d.name || !d.email || !d.password || !d.password2) {
                d.message = 'Please fill in every field';
                return;
            }
            if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email)) {
                d.message = 'That email address does not look right';
                return;
            }
            if(d.password !== d.password2) {
                d.message = 'Passwords do not match';
                d.password = d.password2 = '';
                return;
            }
            d.busy = true;
            $http.post('/api/user/register', { name: d.name, email: d.email, password: d.password }).then(function() {
                d.password = d.password2 = '';
                return session.signIn({ name: d.name, email: d.email }).then(function() {
                    toasts.show('Account created, welcome ' + d.name + '!');
                    loadHistory();
                });
            }).catch(failed).finally(function() { d.busy = false; });
        };

        $scope.signOut = function() {
            session.signOut().then(function() {
                $scope.data.orderHistory = null;
                $scope.data.tab = 'login';
                toasts.show('You have signed out');
            });
        };

        $scope.lineItems = function(order) {
            return ((order.cart && order.cart.items) || []).filter(function(i) { return i.sku !== SHIP_SKU; });
        };

        $scope.totalSpent = function() {
            return ($scope.data.orderHistory || []).reduce(function(n, o) { return n + ((o.cart && o.cart.total) || 0); }, 0);
        };

        function loadHistory() {
            if(!session.user.name) { return; }
            $http.get('/api/user/history/' + encodeURIComponent(session.user.name)).then(function(res) {
                $scope.data.orderHistory = (res.data.history || []).slice().reverse();
            }).catch(function() {
                $scope.data.orderHistory = [];  // 404 = no orders yet
            });
        }

        loadHistory();
    }]);

    // ---------------------------------------------------------------- status
    // Calls each microservice's health endpoint through the ingress and shows
    // the result with its round-trip time: a live view of the cluster.
    robotshop.controller('statusform', ['$scope', '$http', '$interval', '$q', '$window', 'session',
        function($scope, $http, $interval, $q, $window, session) {
        $scope.session = session;
        $scope.Math = $window.Math;
        $scope.host = $window.location.host;
        $scope.services = [
            { id: 'web',       name: 'Web',       tech: 'Nginx + AngularJS', role: 'Storefront and API gateway', path: '/', deps: [] },
            { id: 'catalogue', name: 'Catalogue', tech: 'Node.js',  role: 'Products, categories, search', path: '/api/catalogue/health', deps: [{ key: 'mongo', name: 'MongoDB' }] },
            { id: 'user',      name: 'User',      tech: 'Node.js',  role: 'Accounts, sessions, order history', path: '/api/user/health', deps: [{ key: 'mongo', name: 'MongoDB' }] },
            { id: 'cart',      name: 'Cart',      tech: 'Node.js',  role: 'Shopping carts', path: '/api/cart/health', deps: [{ key: 'redis', name: 'Redis' }] },
            { id: 'shipping',  name: 'Shipping',  tech: 'Java (Spring Boot)', role: 'Countries, cities, quotes', path: '/api/shipping/health', deps: [] },
            { id: 'ratings',   name: 'Ratings',   tech: 'PHP (Symfony)', role: 'Product ratings', path: '/api/ratings/_health', deps: [{ key: 'pdo_connectivity', name: 'MySQL' }] },
            { id: 'payment',   name: 'Payment',   tech: 'Python (Flask)', role: 'Places orders on RabbitMQ', path: '/api/payment/health', deps: [] }
        ];
        $scope.data = { auto: true, checking: false, lastChecked: null };

        function now() { return ($window.performance && $window.performance.now) ? $window.performance.now() : Date.now(); }

        function check(svc) {
            var start = now();
            svc.checking = true;
            // plain-text bodies such as "OK" must not be parsed as JSON
            var lenient = function(body) {
                if(typeof body !== 'string') { return body; }
                try { return angular.fromJson(body); } catch(e) { return body; }
            };
            return $http.get(svc.path, { cache: false, headers: { 'Cache-Control': 'no-cache' }, transformResponse: lenient }).then(function(res) {
                svc.ms = Math.round(now() - start);
                svc.depsUp = {};
                var body = res.data;
                // ratings wraps its checks in { checks: { ... } }
                if(body && body.checks) { body = body.checks; }
                var degraded = false;
                svc.deps.forEach(function(d) {
                    var up = body && typeof body === 'object' ? body[d.key] !== false : true;
                    svc.depsUp[d.key] = up;
                    if(!up) { degraded = true; }
                });
                svc.state = degraded ? 'degraded' : 'up';
            }, function(e) {
                svc.ms = Math.round(now() - start);
                svc.state = 'down';
                svc.code = e.status;
                svc.depsUp = {};
            }).finally(function() {
                svc.checking = false;
                svc.history = (svc.history || []).concat([{ state: svc.state, ms: svc.ms }]).slice(-20);
            });
        }

        $scope.checkAll = function() {
            $scope.data.checking = true;
            $q.all($scope.services.map(check)).finally(function() {
                $scope.data.checking = false;
                $scope.data.lastChecked = new Date();
            });
        };

        $scope.count = function(state) {
            return $scope.services.filter(function(s) { return s.state === state; }).length;
        };
        $scope.avgLatency = function() {
            var up = $scope.services.filter(function(s) { return s.ms !== undefined; });
            return up.length ? Math.round(up.reduce(function(n, s) { return n + s.ms; }, 0) / up.length) : 0;
        };
        $scope.overall = function() {
            if($scope.count('down') > 0) { return 'down'; }
            if($scope.count('degraded') > 0) { return 'degraded'; }
            if($scope.count('up') === $scope.services.length) { return 'up'; }
            return 'checking';
        };

        var timer = $interval(function() {
            if($scope.data.auto && !$scope.data.checking) { $scope.checkAll(); }
        }, 10000);
        $scope.$on('$destroy', function() { $interval.cancel(timer); });

        $scope.checkAll();
    }]);

    // ----------------------------------------------------------------- about
    robotshop.controller('aboutform', ['$scope', function($scope) {
        $scope.features = [
            { icon: 'i-cloud',   title: 'Amazon EKS',            text: 'Managed Kubernetes control plane with a managed node group of two worker nodes.' },
            { icon: 'i-layers',  title: 'Helm chart',            text: 'One chart, three profiles: kind on a laptop, CI on GitHub runners, and EKS.' },
            { icon: 'i-gauge',   title: 'Autoscaling (HPA)',     text: 'Stateless services scale out on CPU with the Horizontal Pod Autoscaler and metrics-server.' },
            { icon: 'i-box',     title: 'Persistent storage',    text: 'MongoDB, MySQL and Redis keep their data on EBS gp3 volumes through the EBS CSI driver.' },
            { icon: 'i-shield',  title: 'Secrets and least privilege', text: 'Random database passwords kept in a Kubernetes Secret, and no Kubernetes API token mounted in any pod.' },
            { icon: 'i-activity',title: 'Health probes',         text: 'Every service has readiness and liveness probes, so Kubernetes only routes to healthy pods.' },
            { icon: 'i-refresh', title: 'CI/CD',                 text: 'GitHub Actions builds, scans (Trivy) and tests every commit in kind; CodeBuild pushes images to ECR.' },
            { icon: 'i-server',  title: 'ALB Ingress',           text: 'The AWS Load Balancer Controller exposes the storefront through an Application Load Balancer.' }
        ];
        $scope.services = [
            { name: 'web',       tech: 'Nginx',       store: '',         note: 'serves the UI, proxies /api/*' },
            { name: 'catalogue', tech: 'Node.js',     store: 'MongoDB',  note: 'products and search' },
            { name: 'user',      tech: 'Node.js',     store: 'MongoDB · Redis', note: 'accounts and orders' },
            { name: 'cart',      tech: 'Node.js',     store: 'Redis',    note: 'carts' },
            { name: 'shipping',  tech: 'Java',        store: 'MySQL',    note: 'cities and quotes' },
            { name: 'ratings',   tech: 'PHP',         store: 'MySQL',    note: 'star ratings' },
            { name: 'payment',   tech: 'Python',      store: 'RabbitMQ', note: 'publishes orders' },
            { name: 'dispatch',  tech: 'Go',          store: 'RabbitMQ', note: 'consumes orders' }
        ];
    }]);

}) (window.angular);
