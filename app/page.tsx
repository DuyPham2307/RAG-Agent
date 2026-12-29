export default function Home() {
	return (
		<main>
			<header>
				<a className="brand" href="/">
					an yên<span>.</span>
				</a>
				<span className="status">KHÔNG GIAN CHUYÊN GIA</span>
			</header>
			<section className="hero">
				<p className="eyebrow">HỆ THỐNG TRA CỨU TÂM LÝ</p>
				<h1>
					Tra cứu tri thức
					<br />
					và <em>hồ sơ.</em>
				</h1>
				<p className="lead">
					Tìm tài liệu tâm lý đã duyệt và tra cứu hồ sơ được phân công.
				</p>
				<a className="button" href="/auth/login">
					Đăng nhập <span>↗</span>
				</a>
				<p className="age-note">
					Đăng nhập Google bằng tài khoản được cấp quyền · Hồ sơ giả lập cho đồ án
				</p>
			</section>
			<aside className="help">
				<span className="help-icon">✳</span>
				<div>
					<strong>Hướng dẫn sử dụng An Yên</strong>
					<p>
						Tìm hiểu cách chọn hồ sơ, tra cứu tài liệu và đối chiếu trích dẫn.
					</p>
				</div>
				<a href="/tro-giup">
					Xem hướng dẫn <span>→</span>
				</a>
			</aside>
			<footer>
				<span>© An Yên · Đồ án hỗ trợ chuyên gia tâm lý</span>
				<span>Không chẩn đoán · Không thay thế chuyên gia</span>
			</footer>
		</main>
	);
}