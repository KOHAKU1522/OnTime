import assert from "node:assert/strict";
import { before, test } from "node:test";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import process from "node:process";
import { readFile } from "node:fs/promises";
import { buildFunctions } from "../scripts/build-functions.mjs";

const run = promisify(execFile);
before(() => buildFunctions());

test("AI function serves guests and enforces rate limits with Lambda require(esm) disabled", async () => {
    const source = `
        import assert from "node:assert/strict";
        import { generateKeyPairSync } from "node:crypto";
        import { Firestore } from "@google-cloud/firestore";
        process.env.FIREBASE_PRIVATE_KEY = generateKeyPairSync("rsa", {
            modulusLength: 2048,
            privateKeyEncoding: { type: "pkcs8", format: "pem" },
            publicKeyEncoding: { type: "spki", format: "pem" },
        }).privateKey;
        const counters = new Map();
        Firestore.prototype.runTransaction = (run) => run({
            get: async (ref) => ({ exists: counters.has(ref.id), data: () => counters.get(ref.id) }),
            set: (ref, data) => counters.set(ref.id, data),
        });
        let geminiCalls = 0;
        globalThis.fetch = async (url) => {
            assert.equal(new URL(url).hostname, "generativelanguage.googleapis.com");
            geminiCalls++;
            return Response.json({ candidates: [{ content: { parts: [{ text: "{}" }] } }] });
        };
        const { default: handler } = await import("./netlify/build/parse-task.mjs");
        const url = "https://example.test/parse-task";
        const context = { ip: "192.0.2.1" };
        const request = (body, headers) => new Request(url, {
            method: "POST", body: JSON.stringify(body), headers,
        });
        const get = await handler(new Request(url));
        assert.equal(get.status, 405);
        assert.equal((await handler(request({}, { "x-forwarded-for": context.ip }))).status, 503);
        assert.equal((await handler(request({}, { authorization: "invalid" }), context)).status, 401);
        assert.equal((await handler(request({}), context)).status, 400);
        assert.equal(geminiCalls, 0);

        const body = { turns: [{ role: "user", text: "明日17時に資料を提出" }], timeZone: "Asia/Tokyo" };
        const guest = await handler(request(body), context);
        assert.equal(guest.status, 200);
        assert.ok((await guest.json()).status);
        assert.equal(counters.get("guest:total").dayCount, 1);
        assert.equal((await handler(request(body), context)).status, 429);
        const sharedLimit = await handler(request(body), { ip: "192.0.2.2" });
        assert.equal(sharedLimit.status, 429);
        assert.match((await sharedLimit.json()).error, /ゲスト全体/);
        assert.equal(geminiCalls, 1);
    `;
    const result = await run(process.execPath, ["--no-experimental-require-module", "--input-type=module", "-e", source], {
        cwd: new URL("../", import.meta.url),
        env: {
            ...process.env,
            GEMINI_API_KEY: "test-not-a-real-api-key",
            FIREBASE_PROJECT_ID: "test-project",
            FIREBASE_CLIENT_EMAIL: "test@example.test",
            PARSE_TASK_LIMIT_PER_MINUTE: "1",
            PARSE_TASK_GUEST_TOTAL_PER_MINUTE: "1",
        },
    });
    assert.equal(result.stderr, "");
});

test("news bundle remains independent of Firebase Admin", async () => {
    const bundle = await readFile(new URL("../netlify/build/generate-news.mjs", import.meta.url), "utf8");
    assert.ok(!bundle.includes("@google-cloud/firestore"));
    const { parseFeed } = await import("../netlify/build/generate-news.mjs");
    const items = parseFeed('<rss><channel><item><title>Test</title><link>javascript:alert(1)</link></item></channel></rss>');
    assert.equal(items[0].link, "");
});
