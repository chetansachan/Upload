import { CreateBucketCommand, HeadBucketCommand, S3Client } from '@aws-sdk/client-s3';
import { loadConfig } from './config/env';

const config = loadConfig();

const client = new S3Client({
  region: config.S3_REGION,
  endpoint: config.S3_ENDPOINT || undefined,
  forcePathStyle: config.S3_FORCE_PATH_STYLE,
  credentials: config.S3_ACCESS_KEY_ID
    ? { accessKeyId: config.S3_ACCESS_KEY_ID, secretAccessKey: config.S3_SECRET_ACCESS_KEY }
    : undefined,
});

async function main(): Promise<void> {
  const maxAttempts = 30;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      try {
        await client.send(new HeadBucketCommand({ Bucket: config.S3_BUCKET }));
        console.log(`Bucket '${config.S3_BUCKET}' already exists.`);
        return;
      } catch (err: any) {
        const name = err?.name || '';
        const statusCode = err?.$metadata?.httpStatusCode;
        if (name === 'NotFound' || name === 'NoSuchBucket' || statusCode === 404) {
          try {
            await client.send(new CreateBucketCommand({ Bucket: config.S3_BUCKET }));
            console.log(`Created bucket '${config.S3_BUCKET}'.`);
          } catch (createErr: any) {
            if (createErr?.name === 'BucketAlreadyOwnedByYou' || createErr?.name === 'BucketAlreadyExists') {
              console.log(`Bucket '${config.S3_BUCKET}' already exists.`);
            } else {
              throw createErr;
            }
          }
          return;
        }
        throw err;
      }
    } catch (err) {
      if (attempt === maxAttempts) {
        console.error(`Failed to initialize bucket after ${maxAttempts} attempts:`, err);
        process.exit(1);
      }
      console.log(`Waiting for S3 storage at ${config.S3_ENDPOINT} (attempt ${attempt}/${maxAttempts})...`);
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
}

main().catch((err) => {
  console.error('Fatal bucket creation error:', err);
  process.exit(1);
});

