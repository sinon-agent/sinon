"use client";

import { type ReactNode, useEffect, useState } from "react";
import { DASH, Ext, short } from "@/components/ui";
import {
  chainName,
  etherscan,
  type FleetRow,
  hashscan,
  type Profile,
  readFleet,
  readProfile,
} from "@/lib/ens";

export type Loaded<T> = T | "error" | null;

/** Reads the sinonai.eth profile and its fleet once, live. */
export function useSinon() {
  const [profile, setProfile] = useState<Loaded<Profile>>(null);
  const [fleet, setFleet] = useState<Loaded<FleetRow[]>>(null);
  useEffect(() => {
    readProfile().then(setProfile, () => setProfile("error"));
    readFleet().then(setFleet, () => setFleet("error"));
  }, []);
  const p = profile && profile !== "error" ? profile : null;
  const rows = fleet && fleet !== "error" ? fleet : null;
  return {
    profile,
    p,
    fleet,
    own: rows?.filter((m) => m.kind !== "target") ?? null,
    targets: rows?.filter((m) => m.kind === "target") ?? null,
  };
}

export const show = (x: ReactNode | null | undefined) =>
  x === null || x === undefined || x === false ? <span className="is-muted">{DASH}</span> : x;

export const state = (x: Loaded<unknown>) =>
  x === null ? "Reading" : x === "error" ? "Unread" : null;

/** The sinonai.eth records, label first, ready to lay out any way. */
export function identity(p: Profile | null): [string, ReactNode][] {
  return [
    ["MCP", p?.mcp],
    ["Web", p?.web],
    [
      "Pays in",
      p?.pays?.length
        ? p.pays.map((a) => (
            <span key={`${a.chainId}${a.address}`} className="line">
              {a.symbol ?? (a.tokenId ? "" : "Native")}{" "}
              {a.tokenId ? (
                <Ext href={hashscan("token", a.tokenId)}>{a.tokenId}</Ext>
              ) : a.address ? (
                short(a.address)
              ) : null}{" "}
              <span className="dim">on {chainName(a.chainId)}</span>
            </span>
          ))
        : null,
    ],
    ["Accounts on", p?.accountChains?.length ? p.accountChains.map(chainName).join(", ") : null],
    [
      "ERC-8004",
      p?.registration && (
        <span className="line">
          Agent #{p.registration.agentId}{" "}
          {p.registration.registry?.address && (
            <Ext href={etherscan(p.registration.registry.address)}>registry</Ext>
          )}{" "}
          <span className={p.registration.linked ? "c-pass" : "c-fail"}>
            {p.registration.linked ? "linked" : "not linked"}
          </span>
        </span>
      ),
    ],
    ["Address", p?.address && <Ext href={etherscan(p.address)}>{short(p.address)}</Ext>],
  ];
}

export type { FleetRow };
