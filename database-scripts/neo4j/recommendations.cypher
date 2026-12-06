// Neo4j Cypher Graph Creation & Recommendation Queries for Mây & Len Handmade NoSQL
// Node Labels (3): User, Product, Category
// Relationship Types (4): BELONGS_TO, VIEWED, PURCHASED, SIMILAR_TO
// Usage:
// docker exec -i handmade-nosql-neo4j-1 cypher-shell -u neo4j -p handmade_dev_password < database-scripts/neo4j/recommendations.cypher

// 1. Create Category nodes
MERGE (cYarn:Category {slug: 'len-soi'}) SET cYarn.name = 'Len sợi';
MERGE (cKit:Category {slug: 'bo-kit-diy'}) SET cKit.name = 'Bộ kit DIY';
MERGE (cHandmade:Category {slug: 'handmade'}) SET cHandmade.name = 'Handmade';
MERGE (cTools:Category {slug: 'dung-cu'}) SET cTools.name = 'Dụng cụ';

// 2. Create Product nodes & BELONGS_TO relationships
MERGE (p1:Product {slug: 'len-milk-cotton-125g'})
SET p1.name = 'Len Milk Cotton 125g', p1.categorySlug = 'len-soi', p1.categoryName = 'Len sợi', p1.priceVnd = 68000, p1.visualTheme = 'coral', p1.ratingCount = 128;

MERGE (p2:Product {slug: 'len-milk-cotton-mint'})
SET p2.name = 'Len Milk Cotton Mint', p2.categorySlug = 'len-soi', p2.categoryName = 'Len sợi', p2.priceVnd = 68000, p2.visualTheme = 'mint', p2.ratingCount = 94;

MERGE (p3:Product {slug: 'len-cotton-lavender'})
SET p3.name = 'Len Cotton Lavender', p3.categorySlug = 'len-soi', p3.categoryName = 'Len sợi', p3.priceVnd = 72000, p3.visualTheme = 'purple', p3.ratingCount = 67;

MERGE (p4:Product {slug: 'combo-len-pastel-5-mau'})
SET p4.name = 'Combo len Pastel 5 màu', p4.categorySlug = 'bo-kit-diy', p4.categoryName = 'Bộ kit DIY', p4.priceVnd = 299000, p4.visualTheme = 'yellow', p4.ratingCount = 52;

MERGE (p5:Product {slug: 'bo-kim-moc-co-ban'})
SET p5.name = 'Bộ kim móc cơ bản', p5.categorySlug = 'dung-cu', p5.categoryName = 'Dụng cụ', p5.priceVnd = 129000, p5.visualTheme = 'cream', p5.ratingCount = 81;

MATCH (p:Product {categorySlug: 'len-soi'}), (c:Category {slug: 'len-soi'}) MERGE (p)-[:BELONGS_TO]->(c);
MATCH (p:Product {categorySlug: 'bo-kit-diy'}), (c:Category {slug: 'bo-kit-diy'}) MERGE (p)-[:BELONGS_TO]->(c);
MATCH (p:Product {categorySlug: 'dung-cu'}), (c:Category {slug: 'dung-cu'}) MERGE (p)-[:BELONGS_TO]->(c);

// 3. Create User nodes and VIEWED / PURCHASED / SIMILAR_TO relationships
MERGE (u1:User {id: 'user-minh-anh', name: 'Minh Anh'});
MERGE (u2:User {id: 'user-thu-ha', name: 'Thu Hà'});

MATCH (u1:User {id: 'user-minh-anh'}), (p1:Product {slug: 'len-milk-cotton-125g'}), (p2:Product {slug: 'len-milk-cotton-mint'}), (p4:Product {slug: 'combo-len-pastel-5-mau'})
MERGE (u1)-[:PURCHASED {weight: 3}]->(p1)
MERGE (u1)-[:PURCHASED {weight: 3}]->(p2)
MERGE (u1)-[:VIEWED {weight: 1}]->(p4)
MERGE (p1)-[:SIMILAR_TO {score: 5}]->(p2);

MATCH (u2:User {id: 'user-thu-ha'}), (p1:Product {slug: 'len-milk-cotton-125g'}), (p3:Product {slug: 'len-cotton-lavender'}), (p5:Product {slug: 'bo-kim-moc-co-ban'})
MERGE (u2)-[:PURCHASED {weight: 3}]->(p1)
MERGE (u2)-[:PURCHASED {weight: 3}]->(p3)
MERGE (u2)-[:PURCHASED {weight: 3}]->(p5)
MERGE (p1)-[:SIMILAR_TO {score: 4}]->(p3);

// 4. Multi-hop Recommendation Query
MATCH (target:Product {slug: 'len-milk-cotton-125g'})
MATCH (rec:Product)
WHERE rec.slug <> target.slug
OPTIONAL MATCH (target)-[:BELONGS_TO]->(c:Category)<-[:BELONGS_TO]-(rec)
OPTIONAL MATCH (target)<-[:PURCHASED|VIEWED]-(u:User)-[:PURCHASED|VIEWED]->(rec)
OPTIONAL MATCH (target)-[sim:SIMILAR_TO]-(rec)
WITH rec,
     CASE WHEN c IS NOT NULL THEN 3 ELSE 0 END AS catScore,
     COUNT(DISTINCT u) * 4 AS coUserScore,
     COALESCE(sim.score, 0) AS simScore
WITH rec, (catScore + coUserScore + simScore) AS totalScore
WHERE totalScore > 0
RETURN rec.slug AS productSlug, rec.name AS productName, totalScore
ORDER BY totalScore DESC
LIMIT 4;
