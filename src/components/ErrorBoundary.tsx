import { Component, type ErrorInfo, type ReactNode } from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    let readable = error.message || 'An unexpected error occurred.';
    try {
      const parsed = JSON.parse(error.message) as { error?: string; operationType?: string; path?: string };
      if (parsed.error && parsed.operationType) {
        readable = `Database ${parsed.operationType} denied on ${parsed.path || 'resource'}: ${parsed.error}`;
      }
    } catch {
      // plain error message
    }
    return { hasError: true, message: readable };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('BridalVault ErrorBoundary:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#FAF7F2] text-[#211D19] flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-[#FFFFFF] border border-[#DED4C5] p-8">
            <p className="text-xs tracking-wide text-[#8C6D38] mb-2">Application notice</p>
            <h1 className="font-display text-3xl font-semibold text-[#211D19] mb-3">
              Something interrupted this view
            </h1>
            <p className="text-sm text-[#3E362E] leading-relaxed mb-6 break-words">
              {this.state.message}
            </p>
            <div className="flex items-center gap-3">
              <button
                onClick={() => window.location.reload()}
                className="px-5 py-2.5 text-sm font-medium bg-[#211D19] text-[#FAF7F2] hover:bg-[#3E362E] transition-colors cursor-pointer"
              >
                Reload workspace
              </button>
              <button
                onClick={() => {
                  window.history.pushState({}, '', '/');
                  this.setState({ hasError: false, message: '' });
                }}
                className="px-5 py-2.5 text-sm font-medium border border-[#DED4C5] text-[#211D19] hover:bg-[#F3EDE3] transition-colors cursor-pointer"
              >
                Return home
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
