import os
import random

from locust import HttpUser, task, between
from random import choice
from random import randint

class UserBehavior(HttpUser):
    wait_time = between(2, 10)

    # source: https://tools.tracemyip.org/search--ip/list
    fake_ip_addresses = [
        # white house
        "156.33.241.5",
        # Hollywood
        "34.196.93.245",
        # Chicago
        "98.142.103.241",
        # Los Angeles
        "192.241.230.151",
        # Berlin
        "46.114.35.116",
        # Singapore
        "52.77.99.130",
        # Sydney
        "60.242.161.215"
    ]

    city_prefixes = ['san', 'new', 'ber', 'par', 'mar', 'lon', 'bad', 'sta', 'kar', 'nov',
                     'ist', 'mos', 'ham', 'ros', 'bel', 'car', 'mon', 'sai', 'por', 'val']

    def on_start(self):
        """ on_start is called when a Locust start before any task is scheduled """
        print('Starting')

    @task
    def login(self):
        fake_ip = random.choice(self.fake_ip_addresses)

        credentials = {
                'name': 'user',
                'password': 'password'
                }
        res = self.client.post('/api/user/login', json=credentials, headers={'x-forwarded-for': fake_ip})
        print('login {}'.format(res.status_code))


    @task
    def load(self):
        fake_ip = random.choice(self.fake_ip_addresses)

        self.client.get('/', headers={'x-forwarded-for': fake_ip})
        user = self.client.get('/api/user/uniqueid', headers={'x-forwarded-for': fake_ip}).json()
        uniqueid = user['uuid']
        print('User {}'.format(uniqueid))

        self.client.get('/api/catalogue/categories', headers={'x-forwarded-for': fake_ip})
        # all products in catalogue
        products = self.client.get('/api/catalogue/products', headers={'x-forwarded-for': fake_ip}).json()
        for i in range(2):
            item = None
            while True:
                item = choice(products)
                if item['instock'] != 0:
                    break

            # vote for item
            if randint(1, 10) <= 3:
                self.client.put('/api/ratings/api/rate/{}/{}'.format(item['sku'], randint(1, 5)), name='/api/ratings/api/rate/[sku]/[n]', headers={'x-forwarded-for': fake_ip})

            self.client.get('/api/catalogue/product/{}'.format(item['sku']), name='/api/catalogue/product/[sku]', headers={'x-forwarded-for': fake_ip})
            self.client.get('/api/ratings/api/fetch/{}'.format(item['sku']), name='/api/ratings/api/fetch/[sku]', headers={'x-forwarded-for': fake_ip})
            self.client.get('/api/cart/add/{}/{}/1'.format(uniqueid, item['sku']), name='/api/cart/add/[id]/[sku]/1', headers={'x-forwarded-for': fake_ip})

        cart = self.client.get('/api/cart/cart/{}'.format(uniqueid), name='/api/cart/cart/[id]', headers={'x-forwarded-for': fake_ip}).json()
        item = choice(cart['items'])
        self.client.get('/api/cart/update/{}/{}/2'.format(uniqueid, item['sku']), name='/api/cart/update/[id]/[sku]/2', headers={'x-forwarded-for': fake_ip})

        # country codes
        code = choice(self.client.get('/api/shipping/codes', headers={'x-forwarded-for': fake_ip}).json())
        # Like the web UI: type the first 3 letters of a city and pick from the
        # autocomplete list (/match). The full /cities/{code} list is never used
        # by the UI and returns up to 216,000 rows (Russia), which made the
        # first EKS load test measure JSON serialisation instead of the shop.
        city = None
        for prefix in random.sample(self.city_prefixes, 5):
            matches = self.client.get('/api/shipping/match/{}/{}'.format(code['code'], prefix), name='/api/shipping/match/[code]/[prefix]', headers={'x-forwarded-for': fake_ip}).json()
            if matches:
                city = choice(matches)
                break
        if city is None:
            return
        print('code {} city {}'.format(code, city))
        shipping = self.client.get('/api/shipping/calc/{}'.format(city['uuid']), name='/api/shipping/calc/[city]', headers={'x-forwarded-for': fake_ip}).json()
        shipping['location'] = '{} {}'.format(code['name'], city['name'])
        print('Shipping {}'.format(shipping))
        # POST
        cart = self.client.post('/api/shipping/confirm/{}'.format(uniqueid), json=shipping, name='/api/shipping/confirm/[id]', headers={'x-forwarded-for': fake_ip}).json()
        print('Final cart {}'.format(cart))

        order = self.client.post('/api/payment/pay/{}'.format(uniqueid), json=cart, name='/api/payment/pay/[id]', headers={'x-forwarded-for': fake_ip}).json()
        print('Order {}'.format(order))

    @task
    def error(self):
        fake_ip = random.choice(self.fake_ip_addresses)
        if os.environ.get('ERROR') == '1':
            print('Error request')
            cart = {'total': 0, 'tax': 0}
            self.client.post('/api/payment/pay/partner-57', json=cart, headers={'x-forwarded-for': fake_ip})


