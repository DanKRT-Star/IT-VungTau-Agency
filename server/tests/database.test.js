import {
    describe,
    it,
    before,
    after,
    afterEach,
} from "node:test";

import assert from "node:assert/strict";
import mongoose from "mongoose";

import {
    connectTestDB,
    clearTestDB,
    disconnectTestDB,
} from "./setup/testDatabase.js";

describe("API Integration Test", () => {
    before(async () => {
        await connectTestDB();
    });

    afterEach(async () => {
        await clearTestDB();
    });

    after(async () => {
        await disconnectTestDB();
    });

    it("should connect to test database", async () => {
        assert.equal(mongoose.connection.readyState, 1);
    });
});