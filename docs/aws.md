# AWS preparation for a future storage adapter

The current application runs locally. This guide describes configuration to review before a separately authorized AWS integration. It does not provision infrastructure.

## Bucket and identities

Choose the account, region and budget before ingest. Use a private general-purpose bucket, bucket-owner-enforced ownership, TLS and server-side encryption. Enable all four S3 Block Public Access settings at bucket and account level where compatible with other workloads. Limit future storage class or lifecycle rules to originals/. Keep previews/, manifests/ and backups/ readily accessible. Review retention and versioning against the number of objects and expected change rate. [S3 Block Public Access](https://docs.aws.amazon.com/AmazonS3/latest/userguide/access-control-block-public-access.html)

| Identity | Scope for policy review |
| --- | --- |
| Administrator | Bucket settings, lifecycle, IAM and billing. Use a separate administrative identity with MFA. |
| Import worker | PutObject under the intended prefixes. For multipart transfers, include AbortMultipartUpload and ListMultipartUploadParts where needed. Scope bucket-level listing separately and use prefix conditions where supported. |
| Gallery | GetObject on previews/. Serve the result only after application authentication. |
| Restore worker | RestoreObject and GetObject on originals/ for restore, status checks and authorized downloads. HeadObject generally requires GetObject. |

Prefer temporary role credentials. Restrict object actions to the bucket/prefix object ARN and bucket actions to the bucket ARN. Review the SDK operations actually used before adding permissions, including KMS permissions if choosing SSE-KMS. Keep delete, bucket administration and billing permissions outside normal application roles. [S3 API permissions reference](https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-with-s3-policy-actions.html)

## Budget and validation

Estimate storage, object counts, requests, retention, retrieval, temporary copies and transfer in the chosen region. Define a monthly cost budget with actual and forecast notifications, assign an owner to receive alerts, and verify delivery. Billing updates can lag usage, so an alert provides no hard spending cap. Require a separate estimate and confirmation before requesting bulk recovery. [AWS Budgets](https://docs.aws.amazon.com/cost-management/latest/userguide/budgets-managing-costs.html) · [Storage cost assumptions](costs.md)

For a future opt-in integration test, use a small synthetic fixture and a dedicated private test prefix. Verify allowed and denied operations with each role, preview availability, storage class, restored-byte checksum and temporary-copy expiry. Validate real archive behavior separately from the local recovery drill.
