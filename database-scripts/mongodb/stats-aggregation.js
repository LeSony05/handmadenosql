// MongoDB Aggregation & Statistics Script for Mây & Len Handmade NoSQL
// Demonstrates statistics across collections: san_pham, danh_muc, don_hang, danh_gia
// Usage:
// docker exec -i handmade-nosql-mongodb-1 mongosh \
//   "mongodb://handmade_admin:handmade_dev_password@127.0.0.1:27017/handmade?authSource=admin" \
//   < database-scripts/mongodb/stats-aggregation.js

const targetDb = db.getSiblingDB('handmade');
const paidOrders = {
  status: { $ne: 'CANCELLED' },
  $or: [
    { paymentStatus: 'PAID' },
    { paymentStatus: { $exists: false }, status: 'COMPLETED', paymentMethod: { $ne: 'VNPAY_QR' } },
  ],
};

print('=== 1. Collection Document Counts ===');
for (const col of ['danh_muc', 'san_pham', 'nguoi_dung', 'don_hang', 'danh_gia']) {
  print(`${col}: ${targetDb.getCollection(col).countDocuments()}`);
}

print('\n=== 2. Product Statistics by Category ($group Aggregation) ===');
printjson(
  targetDb.san_pham
    .aggregate([
      { $match: { status: 'active' } },
      {
        $group: {
          _id: '$categorySlug',
          categoryName: { $first: '$categoryName' },
          productCount: { $sum: 1 },
          totalStock: { $sum: '$stock' },
          minPriceVnd: { $min: '$priceVnd' },
          maxPriceVnd: { $max: '$priceVnd' },
          avgPriceVnd: { $avg: '$priceVnd' },
          inventoryValueVnd: { $sum: { $multiply: ['$priceVnd', '$stock'] } },
        },
      },
      { $sort: { productCount: -1, _id: 1 } },
    ])
    .toArray(),
);

print('\n=== 3. Pipeline 1: Monthly Revenue, Orders & AOV ($dateToString + $group) ===');
printjson(
  targetDb.don_hang
    .aggregate([
      { $match: paidOrders },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m', date: '$createdAt', timezone: 'Asia/Ho_Chi_Minh' } },
          totalRevenueVnd: { $sum: '$totalVnd' },
          totalItemsSold: { $sum: { $sum: '$items.quantity' } },
          totalOrders: { $sum: 1 },
          avgOrderValueVnd: { $avg: '$totalVnd' },
        },
      },
      {
        $project: {
          _id: 0,
          month: '$_id',
          totalRevenueVnd: 1,
          totalOrders: 1,
          totalItemsSold: 1,
          avgOrderValueVnd: { $round: ['$avgOrderValueVnd', 0] },
        },
      },
      { $sort: { month: 1 } },
    ])
    .toArray(),
);

print('\n=== 4. Pipeline 2: Top 5 Best-Selling Yarn SKUs ($unwind -> $group -> $limit 5) ===');
printjson(
  targetDb.don_hang
    .aggregate([
      { $match: paidOrders },
      { $unwind: '$items' },
      {
        $match: {
          $or: [
            { 'items.productType': 'yarn' },
            { 'items.productCode': { $regex: '^LEN-', $options: 'i' } },
          ],
        },
      },
      {
        $group: {
          _id: { sku: '$items.variantSku', productName: '$items.productName' },
          totalQuantitySold: { $sum: '$items.quantity' },
          totalSalesValueVnd: { $sum: '$items.lineTotalVnd' },
        },
      },
      { $sort: { totalQuantitySold: -1, totalSalesValueVnd: -1 } },
      { $limit: 5 },
      {
        $project: {
          _id: 0,
          sku: '$_id.sku',
          productName: '$_id.productName',
          totalQuantitySold: 1,
          totalSalesValueVnd: 1,
        },
      },
    ])
    .toArray(),
);

print('\n=== 5. Pipeline 3: Custom Handmade vs Standard Order Ratio ($facet) ===');
printjson(
  targetDb.don_hang
    .aggregate([
      { $match: { status: { $ne: 'CANCELLED' } } },
      {
        $project: {
          totalVnd: 1,
          hasCustomization: {
            $anyElementTrue: {
              $map: {
                input: { $ifNull: ['$items', []] },
                as: 'it',
                in: {
                  $gt: [{ $size: { $objectToArray: { $ifNull: ['$$it.customOptions', {}] } } }, 0],
                },
              },
            },
          },
        },
      },
      {
        $group: {
          _id: '$hasCustomization',
          orderCount: { $sum: 1 },
          totalRevenueVnd: { $sum: '$totalVnd' },
        },
      },
      {
        $facet: {
          breakdown: [
            {
              $project: {
                orderType: {
                  $cond: [
                    { $eq: ['$_id', true] },
                    'Đơn làm theo yêu cầu (Custom Handmade)',
                    'Đơn tiêu chuẩn (Mua sẵn)',
                  ],
                },
                orderCount: 1,
                totalRevenueVnd: 1,
              },
            },
          ],
          total: [{ $group: { _id: null, grandOrders: { $sum: '$orderCount' } } }],
        },
      },
      { $unwind: '$breakdown' },
      {
        $project: {
          _id: 0,
          orderType: '$breakdown.orderType',
          orderCount: '$breakdown.orderCount',
          totalRevenueVnd: '$breakdown.totalRevenueVnd',
          percentageOfOrders: {
            $round: [
              {
                $multiply: [
                  {
                    $divide: [
                      '$breakdown.orderCount',
                      { $max: [{ $arrayElemAt: ['$total.grandOrders', 0] }, 1] },
                    ],
                  },
                  100,
                ],
              },
              2,
            ],
          },
        },
      },
    ])
    .toArray(),
);

print('\n=== 6. Pipeline 4: Sync Rating Summary from danh_gia -> san_pham ($merge) ===');
targetDb.danh_gia.aggregate([
  {
    $group: {
      _id: '$productSlug',
      avgRating: { $avg: '$rating' },
      totalReviews: { $sum: 1 },
    },
  },
  {
    $project: {
      _id: 0,
      slug: '$_id',
      ratingAverage: { $round: ['$avgRating', 1] },
      ratingCount: '$totalReviews',
      updatedAt: new Date(),
    },
  },
  {
    $merge: {
      into: 'san_pham',
      on: 'slug',
      whenMatched: 'merge',
      whenNotMatched: 'discard',
    },
  },
]);
print('Rating summary synced into san_pham via $merge.');
