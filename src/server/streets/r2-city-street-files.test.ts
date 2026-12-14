import { describe, expect, it, vi } from "vitest";

import { encodeCityStreets, type CityStreets } from "./city-street-files";
import { createR2CityStreetFiles, signS3Request } from "./r2-city-street-files";

const streets: CityStreets = {
  version: "1:abc",
  streets: [
    {
      id: 1,
      areaId: 91738,
      osmWayId: 10,
      path: "_p~iF~ps|U_ulLnnqC",
      lengthMeters: 42.5,
      countsForCoverage: true,
      name: null,
    },
  ],
};

const config = { accountId: "account", accessKeyId: "key", secretAccessKey: "secret", bucket: "cityfil" };

describe("signS3Request", () => {
  it("signs as AWS's own worked example does", () => {
    // "GET Object" in the Signature Version 4 examples of the Amazon S3 API reference.
    const headers = signS3Request({
      method: "GET",
      url: new URL("https://examplebucket.s3.amazonaws.com/test.txt"),
      headers: { Range: "bytes=0-9" },
      accessKeyId: "AKIAIOSFODNN7EXAMPLE",
      secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
      region: "us-east-1",
      now: new Date("2013-05-24T00:00:00Z"),
    });

    expect(headers.authorization).toBe(
      "AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41",
    );
  });
});

describe("R2 city street files", () => {
  it("writes a city's file to its own object and reads it back", async () => {
    let stored: Uint8Array<ArrayBuffer> | undefined;
    const fetchMock = vi.fn<typeof fetch>(async (_url, init) => {
      if (init?.method === "PUT") stored = init.body as Uint8Array<ArrayBuffer>;
      return new Response(init?.method === "GET" ? stored : null);
    });
    const files = createR2CityStreetFiles({ ...config, fetch: fetchMock });

    await files.write(91738, streets);

    expect(await files.read(91738)).toEqual(streets);
    expect(String(fetchMock.mock.calls[0]![0])).toBe(
      "https://account.r2.cloudflarestorage.com/cityfil/city-streets/91738.json.gz",
    );
    expect(Buffer.from(stored!).equals(encodeCityStreets(streets))).toBe(true);
  });

  it("has no file for a city never written, and fails on any other refusal", async () => {
    const missing = createR2CityStreetFiles({ ...config, fetch: async () => new Response(null, { status: 404 }) });
    const refused = createR2CityStreetFiles({ ...config, fetch: async () => new Response(null, { status: 403 }) });

    expect(await missing.read(1)).toBeNull();
    await expect(refused.read(1)).rejects.toThrow("R2 read failed: 403");
    await expect(refused.write(1, streets)).rejects.toThrow("R2 write failed: 403");
  });
});
