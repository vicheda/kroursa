import { GetObjectCommand, UploadPartCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

// Every request within the same hour gets the same URL, so the browser keeps its
// cached copy when a like or comment reloads the album. Valid for 1 to 2 hours.
export const viewUrl = (r2, Bucket, Key, now = Date.now()) =>
  getSignedUrl(r2, new GetObjectCommand({ Bucket, Key, ResponseCacheControl: "private, max-age=3600" }),
    { expiresIn: 7200, signingDate: new Date(now - now % 3600e3) });

// The length is part of the signature, so a part can't be bigger than declared.
export const partUrl = (r2, Bucket, Key, UploadId, PartNumber, ContentLength) =>
  getSignedUrl(r2, new UploadPartCommand({ Bucket, Key, UploadId, PartNumber, ContentLength }),
    { expiresIn: 3600, signableHeaders: new Set(["content-length"]) });

export const downloadUrl = (r2, Bucket, Key, filename) =>
  getSignedUrl(r2, new GetObjectCommand({ Bucket, Key, ResponseContentDisposition: `attachment; filename="${filename}"` }), { expiresIn: 3600 });
