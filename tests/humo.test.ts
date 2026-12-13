import { describe, expect, it } from "vitest";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";

describe("harness", () => {
  it("carga vitest, el SDK y la zona horaria de prueba", () => {
    expect(typeof InMemoryTransport.createLinkedPair).toBe("function");
    expect(typeof Client).toBe("function");
    expect(process.env.TZ_DISPLAY).toBe("America/Santiago");
  });
});
