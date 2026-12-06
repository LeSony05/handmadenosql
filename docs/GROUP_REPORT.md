# Báo cáo Hoạt động Nhóm (Group Activity Report)

**Học phần:** Dữ liệu NoSQL  
**Đề tài:** Hệ thống Thương mại Điện tử *Mây & Len — Handmade NoSQL*

---

## 1. Phân công Nhiệm vụ theo Giai đoạn (Milestones 1–10)

| Thành viên / Vai trò | Hạng mục phụ trách chính | Đầu ra bàn giao | Tỷ lệ hoàn thành |
| --- | --- | --- | --- |
| **Thành viên 1 (Kiến trúc & MongoDB / Redis Backend)** | Thiết lập Monorepo, Docker Compose 4 DB, Health API, MongoDB Catalog/Orders/Reviews, Redis Cart & Product Cache | `compose.yaml`, `apps/api/src/modules/{products,orders,carts,auth,reviews}`, `database-scripts/{mongodb,redis}` | 100% |
| **Thành viên 2 (Cassandra / Neo4j & Kiểm thử Tích hợp)** | Thiết kế keyspace Cassandra `handmade_activity`, đồ thị Neo4j gợi ý sản phẩm, cơ chế fallback, bộ test E2E & script xác minh | `apps/api/src/modules/{activity-logs,recommendations}`, `database-scripts/{cassandra,neo4j}`, `scripts/verify-foundation.mjs` | 100% |
| **Thành viên 3 (Customer Web, Admin Portal & Tài liệu Đồ án)** | Chuyển giao diện prototype *Mây & Len* sang Next.js (`apps/web`, `apps/admin`), viết component tests và bộ tài liệu SRS, SDS, Database Model, Báo cáo | `apps/web`, `apps/admin`, `docs/{SRS,SDS,DATABASE_MODEL,TEST_REPORT,FINAL_REPORT,GROUP_REPORT}.md` | 100% |

---

## 2. Quy trình Làm việc & Kiểm soát Chất lượng

1. **Phát triển hướng kiểm thử (TDD):** Mọi tính năng mới đều bắt đầu từ việc viết unit test / component test / e2e test thất bại (RED), sau đó cài đặt mã nguồn tối thiểu để vượt qua test (GREEN) và chuẩn hóa kiểu tĩnh TypeScript.
2. **Quản lý nhánh & Commit chuẩn Conventional Commits:** Mỗi giai đoạn có commit độc lập, rõ ràng, không chứa file build tạm hoặc thông tin mật khẩu thật.
3. **Tự động hóa xác minh:** Trước khi hoàn tất mỗi mốc, nhóm chạy đầy đủ `npm test`, `npm run typecheck`, `npm run build` và `node scripts/verify-foundation.mjs` trên 4 container Docker đang chạy thực tế.
