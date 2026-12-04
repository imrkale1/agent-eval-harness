"use client";

import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  name: string;
  /** Changing this key resets the boundary (e.g. the selected trial). */
  resetKey?: string | null;
  children: ReactNode;
}

interface State {
  error: Error | null;
  key: string | null | undefined;
}

/** Keeps one panel's failure (e.g. an unexpected trace field) from blanking the whole dashboard. */
export class PanelBoundary extends Component<Props, State> {
  state: State = { error: null, key: this.props.resetKey };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    return props.resetKey !== state.key ? { error: null, key: props.resetKey } : null;
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`[${this.props.name}] render failed`, error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex h-full min-h-32 flex-col items-center justify-center gap-1 rounded-2xl border border-rose-400/20 bg-rose-500/[0.04] p-6 text-center">
          <div className="text-[12px] font-semibold text-rose-200">{this.props.name} couldn&apos;t render this trial</div>
          <div className="max-w-md font-mono text-[10.5px] text-rose-200/70">{this.state.error.message}</div>
        </div>
      );
    }
    return this.props.children;
  }
}
