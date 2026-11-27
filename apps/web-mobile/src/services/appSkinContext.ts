import { createContext } from "react";
import type { AppSkin } from "./appSkin";

export const AppSkinContext = createContext<{ skin: AppSkin; changeSkin: (skin: AppSkin) => void } | null>(null);
