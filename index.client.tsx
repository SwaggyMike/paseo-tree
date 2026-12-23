import { InterfaceSize } from "./client/host/ui";
import type {
  PluginClientContext,
  PluginSidebarViewProps,
  PluginSurfaceProps,
} from "@getpaseo/plugin/client";
import { ChatNote } from "./client/features/chat/ChatNote";
import { SettingsScreen } from "./client/features/settings/SettingsScreen";
import { TreeView } from "./client/features/tree/TreeView";
import { NOTE, noteData } from "./shared/note";

export default function contribute(client: PluginClientContext) {
  const removeNote = client.addTimelineRenderer({
    ...NOTE,
    schema: noteData,
    Component: ChatNote,
  });

  const removeSettings = client.addSettingsScreen({
    id: "appearance",
    title: "Workspace Tree",
    icon: "Settings",
    Component: (props: PluginSurfaceProps) => (
      <InterfaceSize.Provider value={props.theme.fontSize}>
        <SettingsScreen {...props} client={client} />
      </InterfaceSize.Provider>
    ),
  });

  const removeSidebar = client.addSidebarView({
    id: "tree",
    title: "Workspace Tree",
    description: "Collapsible projects, workspaces and color-coded tabs.",
    Component: (props: PluginSidebarViewProps) => (
      <InterfaceSize.Provider value={props.theme.fontSize}>
        <TreeView {...props} client={client} />
      </InterfaceSize.Provider>
    ),
  });

  const removeCommand = client.addCommandCenterItem({
    id: "toggle-tree",
    title: "Toggle Workspace Tree",
    icon: "ListTree",
    context: "global",
    onSelect: () => client.sidebarView.toggle("tree"),
  });

  return () => {
    removeNote();
    removeSettings();
    removeCommand();
    removeSidebar();
  };
}
