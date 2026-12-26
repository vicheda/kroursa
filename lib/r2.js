import { S3Client } from "@aws-sdk/client-s3";
export const Bucket = process.env.R2_BUCKET;
// R2_ENDPOINT is only for testing against a local S3 stand-in.
const local = process.env.R2_ENDPOINT;
export const r2 = new S3Client({ region: "auto",
  endpoint: local || `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  forcePathStyle: !!local,
  requestChecksumCalculation: "WHEN_REQUIRED",
  credentials: { accessKeyId: process.env.R2_ACCESS_KEY_ID, secretAccessKey: process.env.R2_SECRET_ACCESS_KEY } });
