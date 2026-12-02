import { type MouseEvent } from "react";
import { useParams } from "react-router";
import { NotFound } from "@/components/ui";
import type { DashboardData } from "@/lib/model";
import { AppDetail } from "./AppDetail";

export function AppPage({
  data,
  onData = () => {},
  onTip,
}: {
  data: DashboardData;
  onData?: (data: DashboardData) => void;
  onTip: (text: string | null, e?: MouseEvent) => void;
}) {
  const { repo } = useParams();
  const name = repo ?? "";
  const detail = data.repos.find((r) => r.repo === name);
  if (!detail) {
    return <NotFound message={`No application named “${name}” is in this report.`} />;
  }
  return (
    <AppDetail
      repo={detail}
      onTip={onTip}
      onRepo={(next) => onData({ ...data, repos: data.repos.map((r) => (r.repo === next.repo ? next : r)) })}
    />
  );
}
