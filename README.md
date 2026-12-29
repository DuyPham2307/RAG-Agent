# An Yên · RAG-Agent

An Yên là ứng dụng web hỗ trợ chuyên gia tâm lý tra cứu thư viện tri thức đã duyệt và hồ sơ tư vấn được phân công. Quản trị viên quản lý tài khoản chuyên gia, tài liệu, phiên bản và hồ sơ.

Ứng dụng không mở chat cho bệnh nhân, không chẩn đoán và không thay quyết định chuyên môn. Chỉ dùng dữ liệu tổng hợp cho hồ sơ trong phạm vi đồ án. Không gửi dữ liệu bệnh nhân thật tới dịch vụ embedding hoặc mô hình sinh.

## Chức năng

- Đăng nhập Google qua Supabase Auth; quyền admin lấy từ allowlist email phía máy chủ. Chuyên gia phải được đăng ký trước, liên kết đúng tài khoản và còn hoạt động.
- Quản lý email chuyên gia, trạng thái liên kết và quyền hoạt động.
- Nhập PDF/DOCX, xem trước phần văn bản đã trích xuất và các đoạn trước khi gửi duyệt. Chỉ phiên bản được duyệt và đủ điều kiện mới thuộc phạm vi tìm kiếm tri thức.
- Quản lý phiên bản tài liệu; chỉnh sửa tạo phiên bản mới, không ghi đè phiên bản cũ.
- Quản lý hồ sơ tổng hợp, buổi tư vấn, ghi chú, tệp TXT và phân công chuyên gia.
- Tra cứu thư viện tri thức và hồ sơ được phân công trong giao diện hỏi đáp. Hệ thống kết hợp tìm kiếm từ khóa và vectơ, hiển thị trích dẫn để đối chiếu với nguồn và báo khi thiếu căn cứ.
- Hội thoại tra cứu không được lưu thành lịch sử bền vững.

## Kiến trúc

- Next.js App Router, React và TypeScript: giao diện và API.
- Supabase Auth: Google OAuth và phiên xác thực.
- PostgreSQL/pgvector trên Supabase: dữ liệu nghiệp vụ, RPC truy xuất và vector.
- Azure OpenAI deployment: embedding 1536 chiều.
- Endpoint tương thích OpenAI được cấu hình qua `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`: sinh câu trả lời có citation.

Embedding và generation chạy phía máy chủ. Không đưa secret vào client hoặc commit vào Git. `SAFETY_APPROVED` phải giữ `false` cho đến khi có phê duyệt an toàn độc lập; duyệt tài liệu không đồng nghĩa duyệt an toàn hệ thống.

## Yêu cầu

- Node.js 22.17 trở lên.
- npm.
- Supabase project được phép dùng cho môi trường phát triển hoặc staging.
- Google OAuth đã cấu hình trong Supabase.
- Azure embedding deployment cho nhập và truy xuất vector.
- Endpoint generation được cấu hình nếu cần trả lời do mô hình sinh.

## Cài đặt cục bộ

Từ thư mục dự án, cài dependency bằng lockfile:

```bash
npm ci
```

Tạo `.env.local` từ `.env.example`, rồi điền cấu hình của môi trường thử nghiệm. Không đưa giá trị secret vào README, source control hay ảnh chụp báo cáo.

Các biến chính:

| Biến | Mục đích |
|---|---|
| `SITE_URL` | Origin ứng dụng, ví dụ `http://localhost:3000`; phải khớp callback OAuth |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase URL dùng bởi client xác thực |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Publishable key phía client |
| `SUPABASE_URL` | Supabase URL phía máy chủ |
| `SUPABASE_SECRET_KEY` | Secret key server-only cho thao tác backend đặc quyền |
| `KNOWLEDGE_ADMIN_EMAILS` | Email admin đã xác minh, phân cách bằng dấu phẩy; chỉ phía máy chủ |
| `AZURE_OPENAI_ENDPOINT` | Endpoint Azure embeddings |
| `AZURE_OPENAI_KEY` | Khóa Azure server-only |
| `AZURE_OPENAI_EMBEDDING_DEPLOYMENT` | Tên deployment embedding |
| `LLM_BASE_URL` | URL gốc của 9Router, không kèm `/chat/completions` |
| `LLM_API_KEY` | Khóa generation server-only |
| `LLM_MODEL` | Tên model generation |
| `SAFETY_APPROVED` | Giữ `false` nếu chưa có phê duyệt an toàn |

Đăng ký URL callback do Supabase cung cấp (`https://<project-ref>.supabase.co/auth/v1/callback`) trong Google Cloud. Bật Google provider trong Supabase và cho phép callback `${SITE_URL}/auth/callback`. Admin được điều hướng tới `/admin/knowledge`. Admin thêm email Google của chuyên gia tại `/admin/experts`; chuyên gia đăng nhập để liên kết tài khoản.

## Cơ sở dữ liệu và migration

Thư mục `supabase/migrations/` trong repository hiện có migration `001_access.sql` đến `005_upgrade_live_rag.sql`.

- Database mới: chạy lần lượt `001_access.sql`, `002_knowledge.sql`, `003_patients.sql`, `004_retrieval.sql` trong Supabase SQL Editor. **Dừng ở 004**, không chạy `005_upgrade_live_rag.sql` trên lược đồ mới.
- Database đã có dữ liệu: trước hết kiểm tra schema, migration history và dữ liệu hiện tại. Không chạy lại baseline hoặc reset database để “cho khớp”. Migration `005_upgrade_live_rag.sql` là đường nâng cấp cho schema cũ, không phải migration cần chạy lặp tùy tiện.
- Thao tác migration trên Supabase cần được người có quyền database thực hiện và xác minh. README này không khẳng định mọi database staging/production đã được áp dụng cùng phiên bản.

Không bật lịch purge retention mặc định. SQL vận hành có thể gây xóa dữ liệu; chỉ người phụ trách mới triển khai sau khi xác nhận project, lịch, múi giờ, retention và khả năng khôi phục.

## Chạy ứng dụng

Chế độ phát triển:

```bash
npm run dev
```

Mở `http://localhost:3000`.

Chạy bản production cục bộ:

```bash
npm run build
npm start -- --hostname localhost --port 3000
```

Kiểm tra cổng trước khi đăng nhập để chắc chắn đây là tiến trình An Yên. Callback Google phải dùng đúng `SITE_URL` đã cấu hình.

## Kiểm tra

Kiểm tra kiểu và build:

```bash
npx --no-install tsc --noEmit --incremental false
npm run build
```

Kiểm thử Node mặc định:

```bash
npm test
```

Một số bài test HTTP cần máy chủ An Yên đang chạy trên đúng URL được đặt trong `TEST_URL`. Có thể chạy suite mở rộng gồm API knowledge như sau:

```bash
TEST_URL=http://localhost:3000 node --experimental-strip-types --test tests/*.mjs app/admin/knowledge/api.test.mjs
```

Đã có lượt kiểm tra cục bộ ghi nhận 56/56 test đạt, TypeScript thành công và production build tạo 19/19 trang. Đây không phải bằng chứng cho toàn bộ hành trình đăng nhập OAuth, quyền trên staging hoặc round-trip live Azure/generation. Hãy chạy lại kiểm tra trên đúng bản build và môi trường trước khi nghiệm thu.

Kiểm tra phân quyền đăng nhập bằng các tài khoản staging riêng biệt: admin, hai chuyên gia đã đăng ký/liên kết và một tài khoản không có quyền. Dùng hồ sơ tổng hợp; giao ca qua lại và xác nhận chuyên gia cũ bị từ chối, người mới chỉ đọc được ca hiện được giao. Không dùng dữ liệu thật.

## Cấu trúc thư mục

```text
app/                  Giao diện, API và OAuth callback
lib/                  Auth, retrieval, pipeline và xử lý dữ liệu
supabase/migrations/  Schema và RPC theo phiên bản
supabase/operations/  SQL vận hành, không tự động chạy khi cài
scripts/              Kiểm tra migration, RAG và tiện ích ingest
tests/                Unit và integration tests
.env.example          Tên biến cấu hình mẫu, không chứa secret
```
