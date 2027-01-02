import { describe, it } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";

import app from "../app.js";

describe("Express API Test", () => {
    it("GET /api/health - should return status 200", async () => {
        const response = await request(app)
            .get("/api/health");

        assert.equal(response.status, 200);
        assert.equal(response.body.success, true);
        assert.equal(response.body.message, "API đang hoạt động");
    });

    it("GET /api/v1/customers - should reject unauthenticated request", async () => {
        const response = await request(app)
            .get("/api/v1/customers");

        assert.equal(response.status, 401);
    });

    it("CORS - should allow default internal and customer local origins and reject unknown origin", async () => {
        if (process.env.CLIENT_URL) return;

        for (const origin of ["http://localhost:5173", "http://localhost:5174"]) {
            const allowed = await request(app)
                .get("/api/health")
                .set("Origin", origin);

            assert.equal(allowed.status, 200);
            assert.equal(allowed.headers["access-control-allow-origin"], origin);
        }

        const rejected = await request(app)
            .get("/api/health")
            .set("Origin", "https://evil.example.com");

        assert.equal(rejected.status, 403);
    });
});