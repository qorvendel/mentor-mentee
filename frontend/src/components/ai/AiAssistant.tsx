import React, { Suspense, useEffect, useRef, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../api/client';
import { X, Send, Plus, Trash2, History, MessageSquare, Loader2 } from 'lucide-react';
import type { ZaraAnimationName } from '../zara/ZaraController';
import type { ZaraRobotHandle } from '../zara/ZaraRobot';

const ZaraScene = React.lazy(() =>
  import('../zara/ZaraScene').then((m) => ({ default: m.ZaraScene }))
);

/**
 * Lightweight inline SVG ZARA badge used inside the chat panel header & empty state.
 */
const ZaraBadgeIcon: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg
    className={className}
    viewBox="0 0 64 64"
    width="26"
    height="26"
    fill="none"
    aria-hidden="true"
  >
    <circle cx="32" cy="32" r="30" fill="#0B1F4D" stroke="#00E5FF" strokeWidth="2.5" />
    <rect x="16" y="19" width="32" height="24" rx="10" fill="#FFFFFF" />
    <rect x="19" y="23" width="26" height="16" rx="7" fill="#050914" />
    <circle cx="26.5" cy="31" r="3" fill="#00E5FF" />
    <circle cx="37.5" cy="31" r="3" fill="#00E5FF" />
    <path d="M27 36.5C29 38.5 35 38.5 37 36.5" stroke="#00E5FF" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
}

interface ConversationSummary {
  id: string;
  title: string;
  role: string;
  createdAt: string;
  updatedAt: string;
  messageCount: number;
  lastMessage?: string;
}

interface Conversation {
  id: string;
  title: string;
  role: string;
  createdAt: string;
  updatedAt: string;
  messageCount: number;
  messages: ChatMessage[];
}

const ROLE_SUGGESTIONS: Record<string, string[]> = {
  ADMIN: [
    'Summarize the college mentoring dashboard',
    'Explain monthly mentoring coverage',
    'Compare department mentoring statistics',
  ],
  PRINCIPAL: [
    'Summarize college-wide mentoring coverage',
    'Compare department performance',
    'Highlight areas needing attention',
  ],
  DIRECTOR: [
    'Summarize the college mentoring dashboard',
    'Compare department performance',
    'Highlight areas needing attention',
  ],
  HOD: [
    'Summarize my department mentoring coverage',
    'Analyze subject-wise IA averages',
    'Show mentee mentoring frequency',
  ],
  FACULTY: [
    'Summarize my mentees progress',
    'Suggest mentoring discussion points',
    'Give study improvement ideas for a mentee',
  ],
  STUDENT: [
    'Create a weekly study plan',
    'How can I improve my attendance and marks?',
    'Suggest skill development activities',
  ],
};

const SUGGESTIONS = [
  'Explain the mentoring process',
  'How to improve academic performance',
  'Study tips for better results',
  'Career guidance overview',
];

export const AiAssistant: React.FC = () => {
  const { user, isAuthenticated } = useAuth();
  const [isOpen, setIsOpen] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryText, setRetryText] = useState<string | null>(null);
  const [errorKind, setErrorKind] = useState<'quota' | 'offline' | 'timeout' | 'busy' | 'generic' | null>(null);
  const [zaraAnimation, setZaraAnimation] = useState<ZaraAnimationName>('greeting');
  const [showGreetingPill, setShowGreetingPill] = useState(false);
  const [launcherSize, setLauncherSize] = useState<number>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 96 : 160
  );
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const zaraRef = useRef<ZaraRobotHandle>(null);
  const speakingTimerRef = useRef<number | null>(null);
  const inactivityTimerRef = useRef<number | null>(null);
  const hoveredRef = useRef(false);
  const greetedRef = useRef(false);

  const role = user?.role || 'STUDENT';

  const clearInactivityTimers = () => {
    if (inactivityTimerRef.current) {
      window.clearTimeout(inactivityTimerRef.current);
      inactivityTimerRef.current = null;
    }
  };

  const scheduleSleep = () => {
    if (inactivityTimerRef.current) window.clearTimeout(inactivityTimerRef.current);
    inactivityTimerRef.current = window.setTimeout(() => {
      if (!isOpen && !isSending) {
        setZaraAnimation('sleeping');
        zaraRef.current?.playAnimation('sleeping');
      }
    }, 12000);
  };

  const triggerZaraAnimation = (name: ZaraAnimationName) => {
    setZaraAnimation(name);
    zaraRef.current?.playAnimation(name, { forceRestart: true });
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => setLauncherSize(window.innerWidth < 768 ? 96 : 160);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Initial page-load greeting once authenticated, then settle into idle -> sleeping
  useEffect(() => {
    if (!isAuthenticated || greetedRef.current) return;
    greetedRef.current = true;
    triggerZaraAnimation('greeting');
    const t = window.setTimeout(() => {
      if (!hoveredRef.current) {
        setZaraAnimation((prev) => (prev === 'greeting' ? 'idle' : prev));
        scheduleSleep();
      }
    }, 2600);
    return () => window.clearTimeout(t);
  }, [isAuthenticated]);

  // Allow application-wide events (e.g. form success/error) to drive ZARA expressions
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<{ animation?: ZaraAnimationName }>).detail;
      if (detail?.animation) {
        clearInactivityTimers();
        triggerZaraAnimation(detail.animation);
        scheduleSleep();
      }
    };
    window.addEventListener('zara:animate', handler);
    return () => window.removeEventListener('zara:animate', handler);
  }, [isOpen, isSending]);

  useEffect(() => {
    return () => {
      clearInactivityTimers();
      if (speakingTimerRef.current) {
        window.clearTimeout(speakingTimerRef.current);
      }
    };
  }, []);

  const handleLauncherMouseEnter = () => {
    if (hoveredRef.current) return;
    hoveredRef.current = true;
    setShowGreetingPill(true);
    if (isSending) return;
    clearInactivityTimers();
    triggerZaraAnimation('greeting');
  };

  const handleLauncherMouseLeave = () => {
    hoveredRef.current = false;
    setShowGreetingPill(false);
    if (isSending) return;
    if (isOpen) {
      triggerZaraAnimation('listening');
      return;
    }
    clearInactivityTimers();
    triggerZaraAnimation('idle');
    scheduleSleep();
  };

  const scrollToBottom = () => {
    setTimeout(() => {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, 50);
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  useEffect(() => {
    if (isOpen && inputRef.current) {
      inputRef.current.focus();
    }
  }, [isOpen]);

  const loadConversations = async () => {
    try {
      const res = await api.ai.listConversations();
      if (res.success && res.data) {
        setConversations(res.data.conversations);
        const lastId = localStorage.getItem('aiAssistant_lastConversationId');
        if (lastId && res.data.conversations.some((c) => c.id === lastId)) {
          setActiveConversationId(lastId);
        }
      }
    } catch {
      // ignore
    }
  };

  const loadActiveConversation = async (conversationId: string) => {
    try {
      const res = await api.ai.getConversation(conversationId);
      if (res.success && res.data) {
        const conv = res.data.conversation as Conversation;
        setMessages(
          (conv.messages || []).map((m, idx) => ({
            id: `${conversationId}-${idx}`,
            role: m.role,
            content: m.content,
            createdAt: m.createdAt,
          }))
        );
        setActiveConversationId(conversationId);
        localStorage.setItem('aiAssistant_lastConversationId', conversationId);
        setShowHistory(false);
        setError(null);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to load conversation');
    }
  };

  const startNewConversation = async () => {
    setActiveConversationId(null);
    setMessages([]);
    setInput('');
    setShowHistory(false);
    setError(null);
    localStorage.removeItem('aiAssistant_lastConversationId');
    try {
      const res = await api.ai.createConversation();
      if (res.success && res.data) {
        await loadConversations();
      }
    } catch {
      // ignore
    }
  };

  const deleteConversation = async (conversationId: string) => {
    if (!confirm('Delete this conversation? This cannot be undone.')) return;
    try {
      await api.ai.deleteConversation(conversationId);
      if (activeConversationId === conversationId) {
        startNewConversation();
      }
      loadConversations();
    } catch (err: any) {
      setError(err?.message || 'Failed to delete conversation');
    }
  };

  useEffect(() => {
    if (isOpen) {
      loadConversations();
    }
  }, [isOpen]);

  useEffect(() => {
    if (activeConversationId && isOpen) {
      loadActiveConversation(activeConversationId);
    }
  }, [activeConversationId]);

  const handleSend = async () => {
    if (!input.trim() || isSending) return;
    const text = input.trim();
    await sendMessage(text);
  };

  const sendMessage = async (rawText: string) => {
    const text = rawText.trim();
    if (!text || isSending) return;
    setInput('');
    setError(null);
    setErrorKind(null);
    setRetryText(null);
    setIsSending(true);
    triggerZaraAnimation('thinking');

    const tempUserMsg: ChatMessage = {
      id: `temp-user-${Date.now()}`,
      role: 'user',
      content: text,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, tempUserMsg]);

    try {
      const res = await api.ai.chat({
        conversationId: activeConversationId || undefined,
        message: text,
      });
      if (res.success && res.data) {
        const newConvId = res.data.conversationId;
        if (!activeConversationId) {
          setActiveConversationId(newConvId);
          localStorage.setItem('aiAssistant_lastConversationId', newConvId);
        }
        const assistantMsg: ChatMessage = {
          id: `assistant-${Date.now()}`,
          role: 'assistant',
          content: res.data.answer,
          createdAt: new Date().toISOString(),
        };
        setMessages((prev) => [...prev, assistantMsg]);
        triggerZaraAnimation('speaking');
        if (speakingTimerRef.current) window.clearTimeout(speakingTimerRef.current);
        speakingTimerRef.current = window.setTimeout(() => {
          setZaraAnimation((prev) => (prev === 'speaking' ? (isOpen ? 'listening' : 'idle') : prev));
          if (!isOpen) scheduleSleep();
        }, 3200);
        loadConversations();
      } else {
        const msg = res.message || 'Failed to send message';
        fail(res.statusCode, msg, text);
      }
    } catch (err: any) {
      fail(err?.statusCode, err?.rawMessage || err?.message || err?.userMessage, text);
    } finally {
      setIsSending(false);
      inputRef.current?.focus();
    }
  };

  const fail = (statusCode: number | undefined, msg: string | undefined, text: string) => {
    // Remove temporary user message; restore text and show retry
    setMessages((prev) => prev.filter((m) => m.role !== 'user' || !m.id.startsWith('temp-user-')));
    setRetryText(text);
    setInput(text);
    triggerZaraAnimation('error');
    const kind = classifyError(statusCode, msg);
    setErrorKind(kind);
    let friendly = msg || 'Failed to send message';
    if (kind === 'quota') {
      friendly = msg && /usage limit|quota|too many/i.test(msg) ? msg : 'The AI assistant has reached its usage limit. Please try again later.';
    } else if (kind === 'offline') {
      friendly = "Can't reach the AI assistant right now. Check your connection and try again.";
    } else if (kind === 'timeout') {
      friendly = msg && /too long|timeout/i.test(msg) ? msg : 'The AI assistant took too long to respond. Please try again.';
    }
    setError(friendly);
  };

  const classifyError = (statusCode: number | undefined, message?: string): 'quota' | 'offline' | 'timeout' | 'busy' | 'generic' => {
    const m = (message || '').toLowerCase();
    // An HTTP status means the backend answered, so it is authoritative. Only a
    // genuine transport failure (the API client sets statusCode 0 when fetch()
    // itself throws) is an offline/connection problem. Previously the word
    // "unreachable" inside a SERVER message matched here before the 503 branch,
    // so a backend/provider outage was mislabelled as the user's connection.
    if (statusCode === 0) return 'offline';
    if (statusCode === 429) return 'quota';
    if (statusCode === 504) return 'timeout';
    if (statusCode === 503 || statusCode === 502) return 'busy';
    if (statusCode !== undefined) return 'generic';
    // No HTTP status reached us at all (unexpected handler/exception path):
    // fall back to classifying the text.
    if (m.includes('quota') || m.includes('usage limit') || m.includes('too many')) return 'quota';
    if (m.includes('failed to fetch') || m.includes('network') || m.includes('cannot connect') || m.includes('unreachable')) return 'offline';
    if (m.includes('timeout') || m.includes('too long') || m.includes('did not respond')) return 'timeout';
    return 'generic';
  };

  const handleRetry = () => {
    if (!retryText || isSending) return;
    sendMessage(retryText);
  };

  const handleKeyPress = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleSuggestionClick = (suggestion: string) => {
    setInput(suggestion);
    setTimeout(() => inputRef.current?.focus(), 10);
  };

  if (!isAuthenticated) {
    return null;
  }

  const suggestions = ROLE_SUGGESTIONS[role] || SUGGESTIONS;

  return (
    <>
      {/* Floating 3D ZARA AI Assistant Launcher */}
      <button
        type="button"
        className={`ai-assistant-button zara-launcher${isOpen ? ' is-open' : ''}`}
        onMouseEnter={handleLauncherMouseEnter}
        onMouseLeave={handleLauncherMouseLeave}
        onClick={() => {
          const nextOpen = !isOpen;
          setIsOpen(nextOpen);
          clearInactivityTimers();
          if (nextOpen && !isSending) {
            triggerZaraAnimation('listening');
          } else if (!nextOpen && !isSending) {
            triggerZaraAnimation('idle');
            scheduleSleep();
          }
        }}
        aria-label={isOpen ? 'Close ZARA — AI Assistant' : 'Open ZARA — AI Assistant'}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
      >
        {showGreetingPill && !isOpen && (
          <span className="zara-greeting-pill" aria-hidden="true">
            Hi!
          </span>
        )}
        <span className="ai-assistant-launcher-float zara-canvas-host" aria-hidden="true">
          <Suspense
            fallback={
              <span className="zara-loading-pill" aria-hidden="true">
                ZARA
              </span>
            }
          >
            <ZaraScene ref={zaraRef} animation={zaraAnimation} size={launcherSize} />
          </Suspense>
        </span>
        <span className="ai-assistant-button-tooltip" aria-hidden="true">
          ZARA — AI Assistant
        </span>
      </button>

      {/* Chat Panel */}
      {isOpen && (
        <div
          className="ai-assistant-panel"
          role="dialog"
          aria-label="ZARA — AI Assistant"
        >
          {/* Header */}
          <div className="ai-assistant-header">
            <div className="ai-assistant-header-title">
              <ZaraBadgeIcon className="ai-assistant-header-icon" />
              <span>ZARA — AI Assistant</span>
            </div>
            <div className="ai-assistant-header-actions">
              <button
                className="ai-assistant-icon-btn"
                onClick={() => setShowHistory(!showHistory)}
                title="Conversation History"
                aria-label="Toggle conversation history"
              >
                <History size={18} />
              </button>
              <button
                className="ai-assistant-icon-btn"
                onClick={startNewConversation}
                title="New Conversation"
                aria-label="Start new conversation"
              >
                <Plus size={18} />
              </button>
              <button
                className="ai-assistant-icon-btn"
                onClick={() => setIsOpen(false)}
                title="Close"
                aria-label="Close AI assistant"
              >
                <X size={18} />
              </button>
            </div>
          </div>

          <div className="ai-assistant-body">
            {/* History Sidebar */}
            {showHistory && (
              <div className="ai-assistant-history">
                <div className="ai-assistant-history-title">
                  <MessageSquare size={16} />
                  Conversations
                </div>
                <div className="ai-assistant-history-list">
                  {conversations.length === 0 ? (
                    <div className="ai-assistant-history-empty">No conversations yet</div>
                  ) : (
                    conversations.map((conv) => (
                      <div
                        key={conv.id}
                        className={`ai-assistant-history-item ${activeConversationId === conv.id ? 'active' : ''}`}
                        onClick={() => loadActiveConversation(conv.id)}
                      >
                        <div className="ai-assistant-history-item-title">{conv.title}</div>
                        <div className="ai-assistant-history-item-meta">
                          {conv.messageCount} messages
                        </div>
                        <button
                          className="ai-assistant-history-item-delete"
                          onClick={(e) => {
                            e.stopPropagation();
                            deleteConversation(conv.id);
                          }}
                          aria-label="Delete conversation"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* Messages */}
            <div className="ai-assistant-messages">
              {messages.length === 0 ? (
                <div className="ai-assistant-empty">
                  <ZaraBadgeIcon className="ai-assistant-empty-icon" />
                  <h4>Hi! I'm ZARA, your AI assistant. How can I help you today?</h4>
                  <p>Ask me anything about your role. I'm here to help.</p>
                  <div className="ai-assistant-suggestions">
                    {suggestions.map((s, i) => (
                      <button
                        key={i}
                        className="ai-assistant-suggestion-chip"
                        onClick={() => handleSuggestionClick(s)}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <>
                  {messages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`ai-assistant-message ${msg.role === 'user' ? 'user' : 'assistant'}`}
                    >
                      <div className="ai-assistant-message-content">{msg.content}</div>
                    </div>
                  ))}
                  {isSending && (
                    <div className="ai-assistant-message assistant">
                      <div className="ai-assistant-message-content">
                        <div className="ai-assistant-typing">
                          <Loader2 size={16} className="spin" />
                          <span>Thinking...</span>
                        </div>
                      </div>
                    </div>
                  )}
                </>
              )}
              <div ref={messagesEndRef} />
            </div>
          </div>

          {/* Error Banner */}
          {error && (
            <div className="ai-assistant-error">
              <span>{error}</span>
              {retryText && !isSending && (
                <button
                  onClick={handleRetry}
                  aria-label="Retry sending message"
                  style={{
                    marginLeft: '8px',
                    padding: '2px 8px',
                    fontSize: '12px',
                    cursor: 'pointer',
                    border: '1px solid rgba(255,255,255,0.4)',
                    background: 'rgba(255,255,255,0.2)',
                    color: '#fff',
                    borderRadius: '4px',
                  }}
                >
                  Retry
                </button>
              )}
              <button
                onClick={() => {
                  setError(null);
                  setErrorKind(null);
                  setRetryText(null);
                }}
                aria-label="Dismiss error"
                style={{ marginLeft: retryText && !isSending ? '4px' : 'auto' }}
              >
                <X size={14} />
              </button>
            </div>
          )}


          {/* Input */}
          <div className="ai-assistant-input-area">
            <input
              ref={inputRef}
              type="text"
              className="ai-assistant-input"
              placeholder={errorKind === 'quota' ? 'AI usage limit reached. Try again later or adjust your question.' : 'Type your message...'}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyPress}
              disabled={isSending}
            />
            <button
              className="ai-assistant-send-btn"
              onClick={handleSend}
              disabled={isSending || !input.trim()}
              aria-label="Send message"
            >
              {isSending ? <Loader2 size={18} className="spin" /> : <Send size={18} />}
            </button>
          </div>
        </div>
      )}
    </>
  );
};
