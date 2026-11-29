## 1. Prepare the protected build

- [x] 1.1 Add the Fastify beta gate before static serving and account routes. Reuse scrypt hashing and provide a local stdin-based hash command. Add the two beta variables to the environment example.
- [x] 1.2 Verify direct HTML and API access, signup and SMS denial, correct admission, expiry, rotation, health checks and missing configuration. Verify that beta admission endpoints are excluded from service-worker caching.

## 2. Provision Render and verify access

- [x] 2.1 Follow the Render guide to create Free Postgres and a Free Web Service in the same region. Deploy the protected commit using the internal database URL.
- [ ] 2.2 Verify PostgreSQL persistence across a web-service restart and a second browser. Anonymous admission, the seeded login and independent registration with a simulated code passed on Render.
- [ ] 2.3 Verify a downloaded tour on an actual phone in airplane mode. Record device, commit, network and outcome in the offline acceptance record. Hand off the private URL and test instructions when the checks pass.
- [ ] 2.4 Record the test start and shutdown dates. At day 15 stop the web service and follow the data disposition in the guide.
