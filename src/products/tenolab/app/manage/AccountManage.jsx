import React from "react";
import { useOverview } from "./Companies.jsx";
import CompanyAccounts from "./CompanyAccounts.jsx";
import { Title } from "./parts.jsx";

/* アカウント管理（管理者のみ。2026-12-02、モック leafit-account-manage.html。旧「アカウント発行」）
   #/manage/accounts  すべての企業のアカウントを探す・止める・完全に消す。発行は右上から #/manage/accounts/new へ */
export default function AccountManage({ go }) {
  const ov = useOverview();
  const companies = ov.data?.companies || [];
  return (
    <>
      <Title eyebrow="ACCOUNTS" title="アカウント管理">
        <button type="button" className="btn" onClick={() => go("#/manage/accounts/new")}>アカウントを発行</button>
      </Title>
      <CompanyAccounts companies={companies} go={go} />
    </>
  );
}
