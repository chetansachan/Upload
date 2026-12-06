import {
  CreateBucketCommand,
  HeadBucketCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { loadConfig } from '../src/config/env';

const config = loadConfig();

const client = new S3Client({
  region: config.S3_REGION,
  endpoint: config.S3_ENDPOINT || undefined,
  forcePathStyle: config.S3_FORCE_PATH_STYLE,
  credentials: config.S3_ACCESS_KEY_ID
    ? { accessKeyId: config.S3_ACCESS_KEY_ID, secretAccessKey: config.S3_SECRET_ACCESS_KEY }
    : undefined,
});

try {
  await client.send(new HeadBucketCommand({ Bucket: config.S3_BUCKET }));
  console.log(`Bucket ${config.S3_BUCKET} already exists`);
} catch {
  await client.send(new CreateBucketCommand({ Bucket: config.S3_BUCKET }));
  console.log(`Created bucket ${config.S3_BUCKET}`);
}
