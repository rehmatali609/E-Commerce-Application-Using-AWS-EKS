#
# Build stage
# The previous build used debian:10, whose package repositories were moved to
# archive.debian.org in 2024, so "apt-get update" no longer works there.
# The official Maven image already contains Maven and a Java 8 JDK.
#
FROM maven:3.9-eclipse-temurin-8 AS build

WORKDIR /opt/shipping

COPY pom.xml /opt/shipping/
RUN mvn -q dependency:resolve
COPY src /opt/shipping/src/
RUN mvn -q package

#
# Run stage: Java 8 runtime only (Spring Boot 2.3 targets Java 8)
#
FROM eclipse-temurin:8-jre

EXPOSE 8080

WORKDIR /opt/shipping

ENV CART_ENDPOINT=cart:8080 \
    DB_HOST=mysql \
    JAVA_OPTS="-Xmn256m -Xmx768m"

COPY --from=build /opt/shipping/target/shipping-1.0.jar shipping.jar

# Run as an unprivileged user
RUN useradd --uid 10001 --no-create-home shipping
USER 10001

# JAVA_OPTS can be overridden per environment (the Helm chart sets a smaller heap)
CMD ["sh", "-c", "exec java $JAVA_OPTS -jar shipping.jar"]
