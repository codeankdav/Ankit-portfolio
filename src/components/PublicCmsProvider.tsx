"use client";

import React, { createContext, useContext } from "react";
import {
  resolvePublicCmsViewModel,
  type PublicCmsViewModel,
} from "@/lib/public-cms-types";
import { PROTECTED_IDENTITY } from "@/lib/cms-identity";

const FALLBACK_VIEW_MODEL: PublicCmsViewModel = resolvePublicCmsViewModel({
  status: "uninitialized",
  protectedIdentity: PROTECTED_IDENTITY,
  profile: null,
  settings: null,
  skills: [],
  education: [],
  experience: [],
});

const PublicCmsContext = createContext<PublicCmsViewModel>(FALLBACK_VIEW_MODEL);

export function PublicCmsProvider({
  value,
  children,
}: {
  value: PublicCmsViewModel;
  children: React.ReactNode;
}) {
  return (
    <PublicCmsContext.Provider value={value}>
      {children}
    </PublicCmsContext.Provider>
  );
}

export function usePublicCms(): PublicCmsViewModel {
  return useContext(PublicCmsContext);
}
