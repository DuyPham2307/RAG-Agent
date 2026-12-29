export default function AgeConsent() {
  return (
    <main>
      <h1>Xác nhận độ tuổi</h1>
      <p>An Yên dành cho người từ đủ 18 tuổi. Bạn không cần cung cấp ngày sinh.</p>
      <form method="post" action="/auth/consent">
        <button type="submit" name="adult" value="yes">Tôi đã đủ 18 tuổi</button>
      </form>
      <p><a href="/">Quay lại trang chủ</a></p>
    </main>
  );
}
