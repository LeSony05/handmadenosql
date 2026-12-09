import { readFile } from 'node:fs/promises';
import { MongoClient } from 'mongodb';
import { createClient } from 'redis';

const oldImages = {
  'len-milk-cotton-125g': 'yarn-milk-cotton.jpg',
  'bo-kit-moc-tulip': 'diy-crochet-kit.jpg',
  'tui-moc-daisy-mini': 'handmade-daisy-bag.jpg',
  'bo-kim-moc-can-mem': 'tools-crochet-hooks.jpg',
  'len-nhung-baby-blue': 'yarn-pastel-velvet.jpg',
  'tho-bong-moc-tay-mo': 'handmade-amigurumi-rabbit.jpg',
  'len-milk-cotton-mint': 'yarn-pastel-velvet.jpg',
  'len-cotton-lavender': 'yarn-pastel-velvet.jpg',
  'combo-len-pastel-5-mau': 'yarn-pastel-velvet.jpg',
  'bo-kim-moc-co-ban': 'tools-crochet-hooks.jpg',
  'khan-choang-co-len-cuu': 'handmade-scarf-tulip.jpg',
  'len-merino-da-lat-50g': 'yarn-milk-cotton.jpg',
  'bo-hoa-tulip-len-thu-cong': 'handmade-scarf-tulip.jpg',
  'mu-beanie-len-cuu-em-be': 'handmade-amigurumi-rabbit.jpg',
  'bo-kit-moc-tui-tote-hoa-cuc': 'handmade-daisy-bag.jpg',
  'bat-dung-len-go-thong-da-lat': 'tools-yarn-bowl.jpg',
  'bo-keo-bam-va-phu-kien-moc': 'tools-yarn-bowl.jpg',
};
const previousReferences = {
  'len-milk-cotton-125g': '/images/products/reference/cotton-yarn.jpg',
};

if (!process.env.MONGODB_URI) throw new Error('Cần cấu hình MONGODB_URI.');
const manifest = JSON.parse(await readFile(new URL('../docs/product-photo-manifest.json', import.meta.url), 'utf8'));
const mongo = new MongoClient(process.env.MONGODB_URI);
let redis;

try {
  await mongo.connect();
  const products = mongo.db().collection('san_pham');
  const changed = [];
  for (const [slug, photo] of Object.entries(manifest.products)) {
    const imageUrl = `/images/products/reference/${photo}.jpg`;
    const priorImage = previousReferences[slug];
    const eligibleImageUrls = [{ imageUrl: `/images/products/${oldImages[slug]}` }, { imageUrl: { $exists: false } }];
    const eligibleGalleries = [{ imageUrls: { $exists: false } }, { imageUrls: { $size: 0 } }];
    if (priorImage) {
      eligibleImageUrls.push({ imageUrl: priorImage });
      eligibleGalleries.push({ imageUrls: [priorImage] });
    }
    const result = await products.updateOne({
      slug,
      $and: [
        { $or: eligibleImageUrls },
        { $or: eligibleGalleries },
      ],
    }, { $set: { imageUrl, imageUrls: [imageUrl] } });
    if (result.modifiedCount) changed.push(slug);
  }
  if (changed.length && process.env.REDIS_URL) {
    redis = createClient({ url: process.env.REDIS_URL });
    await redis.connect();
    await redis.del(changed.map((slug) => `cache:product:${slug}`));
  }
  console.log(`Đã đồng bộ ${changed.length}/${Object.keys(manifest.products).length} sản phẩm mẫu. Ảnh Admin khác ảnh seed được giữ nguyên.`);
} finally {
  if (redis?.isOpen) await redis.quit();
  await mongo.close();
}
