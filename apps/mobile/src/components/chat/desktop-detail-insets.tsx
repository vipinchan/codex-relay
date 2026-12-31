import { createContext, useContext, type ReactNode } from "react";
const Context = createContext(false);
export function DesktopDetailInsetProvider({ children }: { children: ReactNode }) {
  return <Context.Provider value>{children}</Context.Provider>;
}
export const useDesktopDetailInsets = () => useContext(Context);
