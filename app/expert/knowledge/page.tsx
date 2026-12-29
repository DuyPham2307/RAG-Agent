import { redirect } from "next/navigation";
import { requireExpert } from "@/lib/expert/access";
import Workspace from "./workspace";

export default async function KnowledgePage() {
  if (!await requireExpert()) redirect("/");
  return <Workspace />;
}
