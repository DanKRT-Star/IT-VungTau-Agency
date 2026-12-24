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
});