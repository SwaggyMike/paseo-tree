import React from "react";
import { Pressable, Text } from "react-native";

type Props = {
  fallbackColor: string;
  label?: string;
  children: React.ReactNode;
};

type State = { hasError: boolean };

export class ErrorBoundary extends React.Component<Props, State> {
  override state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  override render() {
    if (this.state.hasError) {
      return (
        <Pressable
          accessibilityRole="button"
          onPress={() => this.setState({ hasError: false })}
          style={{ minHeight: 44, padding: 8, justifyContent: "center" }}
        >
          <Text style={{ color: this.props.fallbackColor }}>
            {this.props.label ?? "Unable to display this item."} Retry
          </Text>
        </Pressable>
      );
    }
    return this.props.children;
  }
}
