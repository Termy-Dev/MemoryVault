# Cost assumptions

The local slice uses the host's disk, compute and electricity. The following example retains the project brief's hypothetical EUR rates and decimal GB. It illustrates the future cloud model.

| Input | Assumption |
| --- | ---: |
| Originals | 2,000 GB |
| Previews | 10 GB |
| Archive storage | €0.0009/GB/month |
| Standard storage | €0.0212/GB/month |
| VAT assumption | 22% |
| Horizon | 240 months |

Monthly storage = (2,000 × 0.0009 + 10 × 0.0212) × 1.22 = **€2.45464**. Holding all inputs fixed gives **€589.11** over 20 years. Adding 100 GB at the start of each year after the first gives 2,950 GB average originals, or €839.46 over 20 years with fixed previews. With proportional preview growth, average previews are 14.75 GB and the total is €868.94.

A production estimate also needs an object count. Each Deep Archive object carries 8 KB billed at Standard rates and 32 KB at the archive rate. Deep Archive has a 180-day minimum storage duration. Add request charges, retrieval, temporary restored copies, transfer, version retention, manifests, backups and hosting separately. Before any real import, verify the region, billing units, current rates, exchange rate and applicable tax. [AWS S3 pricing](https://aws.amazon.com/s3/pricing/) · [AWS Pricing Calculator](https://calculator.aws/)
