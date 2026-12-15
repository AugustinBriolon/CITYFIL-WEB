import { createHash, createHmac } from "node:crypto";

import { cityStreetFileKey, decodeCityStreets, encodeCityStreets, type CityStreetFiles } from "./city-street-files";

const sha256Hex = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");
const hmac = (key: string | Uint8Array, data: string) => createHmac("sha256", key).update(data).digest();

type S3Request = {
  method: "GET" | "PUT";
  url: URL;
  /** Sent and signed with the request, besides the ones signing adds. */
  headers?: Record<string, string>;
  body?: Uint8Array;
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
  now: Date;
};

/**
 * The headers of a request signed with AWS Signature Version 4, which R2 speaks as S3 does. Written here rather
 * than taken from an SDK: two calls do not justify one.
 * shortcut: no query string and no path that needs escaping, add both before signing anything but plain keys.
 */
export function signS3Request(request: S3Request): Record<string, string> {
  const timestamp = request.now.toISOString().replace(/[-:]|\.\d{3}/g, "");
  const date = timestamp.slice(0, 8);
  const headers: Record<string, string> = {
    ...Object.fromEntries(Object.entries(request.headers ?? {}).map(([name, value]) => [name.toLowerCase(), value])),
    host: request.url.host,
    "x-amz-content-sha256": sha256Hex(request.body ?? ""),
    "x-amz-date": timestamp,
  };
  const names = Object.keys(headers).sort();
  const canonicalRequest = [
    request.method,
    request.url.pathname,
    "",
    ...names.map((name) => `${name}:${headers[name]!.trim()}`),
    "",
    names.join(";"),
    headers["x-amz-content-sha256"],
  ].join("\n");
  const scope = `${date}/${request.region}/s3/aws4_request`;
  const signingKey = ["s3", "aws4_request"].reduce<Uint8Array>(
    (key, part) => hmac(key, part),
    hmac(hmac(`AWS4${request.secretAccessKey}`, date), request.region),
  );
  const signature = hmac(signingKey, ["AWS4-HMAC-SHA256", timestamp, scope, sha256Hex(canonicalRequest)].join("\n"));
  // `fetch` sets Host itself.
  return {
    ...Object.fromEntries(Object.entries(headers).filter(([name]) => name !== "host")),
    authorization: `AWS4-HMAC-SHA256 Credential=${request.accessKeyId}/${scope}, SignedHeaders=${names.join(";")}, Signature=${signature.toString("hex")}`,
  };
}

export type R2Config = {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  fetch?: typeof fetch;
  now?: () => Date;
};

const REQUEST_TIMEOUT_MS = 10_000;

/** City street files in a Cloudflare R2 bucket (ADR 0069), one object per city. */
export function createR2CityStreetFiles({
  accountId,
  accessKeyId,
  secretAccessKey,
  bucket,
  fetch: fetchImpl = fetch,
  now = () => new Date(),
}: R2Config): CityStreetFiles {
  async function send(method: "GET" | "PUT", areaId: number, body?: Uint8Array<ArrayBuffer>): Promise<Response> {
    const url = new URL(`https://${accountId}.r2.cloudflarestorage.com/${bucket}/${cityStreetFileKey(areaId)}`);
    const headers = signS3Request({ method, url, body, accessKeyId, secretAccessKey, region: "auto", now: now() });
    return fetchImpl(url, { method, headers, body, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  }

  return {
    async read(areaId) {
      const response = await send("GET", areaId);
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`R2 read failed: ${response.status}`);
      return await decodeCityStreets(new Uint8Array(await response.arrayBuffer()));
    },
    async write(areaId, streets) {
      const response = await send("PUT", areaId, new Uint8Array(encodeCityStreets(streets)));
      if (!response.ok) throw new Error(`R2 write failed: ${response.status}`);
    },
  };
}
