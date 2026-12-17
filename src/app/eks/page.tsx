import { redirect } from "next/navigation"

// "Clusters" has no page of its own yet; its only section so far is Images.
export default function ClustersPage() {
  redirect("/eks/images")
}
