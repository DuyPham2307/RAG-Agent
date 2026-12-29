export default function Help() {
 return <main className="guide">
  <header><a className="brand" href="/">an yên<span>.</span></a><a href="/expert/knowledge">Tra cứu tri thức →</a></header>
  <h1>Hướng dẫn sử dụng An Yên</h1>
  <p>Đăng nhập bằng tài khoản Google đã được cấp quyền. Nếu không vào được hệ thống, hãy kiểm tra email đang dùng hoặc liên hệ quản trị viên.</p>
  <h2>Tra cứu tài liệu chuyên môn</h2>
  <p>Trong <a href="/expert/knowledge">Tra cứu tri thức</a>, nhập câu hỏi và chọn “Gửi câu hỏi”. Hệ thống chỉ tìm trong tài liệu đã duyệt. Không nhập thông tin bệnh nhân vào mục này.</p>
  <h2>Tra cứu hồ sơ được phân công</h2>
  <p>Mở <a href="/expert/patients">Tra cứu hồ sơ</a>, chọn một hồ sơ hoặc tất cả hồ sơ được giao. Bật “Tra cứu thêm thư viện đã duyệt” nếu cần đối chiếu với tài liệu chuyên môn.</p>
  <p>Ví dụ: “Buổi tư vấn ngày 20/12 ghi nhận những thay đổi nào về giấc ngủ?” Nếu chưa đủ thông tin, hãy kiểm tra nguồn đã chọn và nêu rõ ngày hoặc nội dung cần tìm.</p>
  <h2>Đối chiếu câu trả lời</h2>
  <p>Trong mục “Trích dẫn”, đối chiếu từng ý với đoạn văn gốc. Kiểm tra tên tài liệu hoặc ngày tư vấn để phân biệt thông tin từ thư viện với ghi chú và tệp đính kèm.</p>
  <p>An Yên không lưu lịch sử hội thoại. Khi đổi nguồn, nội dung trao đổi hiện tại sẽ bị xóa.</p>
  <h2>Dành cho quản trị viên</h2>
  <p>Thêm email chuyên gia và chờ họ đăng nhập lần đầu để liên kết tài khoản. Sau đó, mở “Quản lý hồ sơ” để phân công ca. Chỉ dùng dữ liệu mẫu trong hồ sơ và tệp đính kèm.</p>
  <p>Khi nhập tài liệu, kiểm tra văn bản và các đoạn trích trước khi gửi. Chuyên gia chỉ tra cứu được phiên bản đã duyệt.</p>
  <section className="urgent"><h2>Phạm vi hỗ trợ</h2>
   <p>An Yên hỗ trợ tra cứu, không chẩn đoán hoặc thay thế quyết định chuyên môn. Trong tình huống khẩn cấp, hãy liên hệ trực tiếp dịch vụ khẩn cấp tại địa phương.</p>
  </section>
 </main>;
}
