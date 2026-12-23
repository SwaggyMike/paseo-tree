import { createContext, useContext } from "react";
import type { GestureResponderEvent } from "react-native";
import { IconButton } from "../../ui/ActionButton";
import type { TreeContextValue } from "./TreeContext";

// Only the current row's controls are Tab stops. The header uses the defaults.
export const RowTabStop = createContext(true);

export function HeaderButton({
  ctx,
  label,
  icon,
  run,
}: {
  ctx: TreeContextValue;
  label: string;
  icon: string;
  run: (event: GestureResponderEvent) => void;
}) {
  const tabStop = useContext(RowTabStop);
  return (
    <IconButton
      colors={ctx.theme.colors}
      touch={ctx.touch}
      label={label}
      icon={icon}
      tabStop={tabStop}
      run={run}
    />
  );
}
