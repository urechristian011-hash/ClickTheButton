import { notFound } from "next/navigation";
import VaultClient from "@/components/VaultClient";
import { puzzle } from "@/lib/puzzle/instance";

export const dynamic = "force-dynamic";
export const metadata = { title: "The Big Button", robots: { index: false, follow: false } };

export default async function VaultPage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  // anything but the secret address is an ordinary 404
  if (!(await puzzle.vaultKeyOk(decodeURIComponent(key)))) notFound();
  return <VaultClient vaultKey={decodeURIComponent(key)} />;
}
