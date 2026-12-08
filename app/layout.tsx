import "./globals.css";
export const metadata = { title: "Shop Knowledge" };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (<html lang="en"><head>
    <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible:wght@400;700&display=swap" />
  </head><body><main>{children}</main></body></html>);
}
