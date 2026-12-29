import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = {
	title: "An Yên — Tra cứu tâm lý",
	description: "Tra cứu tri thức tâm lý và hồ sơ được phân công.",
};
export default function RootLayout({
	children,
}: Readonly<{ children: React.ReactNode }>) {
	return (
		<html lang="vi">
			<body>{children}</body>
		</html>
	);
}
