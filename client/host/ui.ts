import { createContext, useContext } from "react";
import type { PluginTheme } from "@getpaseo/plugin";
export const InterfaceSize = createContext<PluginTheme["fontSize"]>(undefined);
export function useInterfaceSize() {
  return useContext(InterfaceSize) ?? { base: 14, sm: 12 };
}
export {
  copyText,
  Icon,
  Loading,
  Modal,
  ProjectIcon,
  ProviderIcon,
  ScrollView,
  SettingsAction,
  SettingsCard,
  SettingsRow,
  SettingsSection,
  SettingsSelect,
  SettingsSwitch,
  TextInput,
  useToast,
} from "@getpaseo/plugin/client/ui";
