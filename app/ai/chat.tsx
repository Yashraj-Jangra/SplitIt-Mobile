import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  ScrollView,
  type ScrollViewInstance,
  Platform,
  Keyboard,
  Alert,
  Modal,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import {
  X,
  Send,
  Sparkles,
  Bot,
  User,
  CheckCircle2,
  Trash2,
  ArrowRight,
  TrendingUp,
  TrendingDown,
  Info,
  Copy,
  Check,
  Square,
  RotateCcw,
  Scale,
  Receipt,
  ShieldCheck,
  Calculator,
  Database,
  Cpu,
} from 'lucide-react-native';
import * as Clipboard from 'expo-clipboard';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { haptics } from '../../src/services/haptics.service';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import { THEME } from '../../src/constants/theme';
import { aiService, BudgetActionProposal } from '../../src/services/ai.service';
import { QuantumLogo } from '../../src/components/brand/QuantumLogo';
import { AiMarkdownView } from '../../src/components/ai/AiMarkdownView';
import { AiThinkingShine } from '../../src/components/ai/AiThinkingShine';
import { KeyboardStickyBottomBar } from '../../src/components/common/KeyboardStickyBottomBar';
import { useCurrency, getActiveCurrencySymbol } from '../../src/contexts/currency.context';
import { useAppTheme } from '../../src/contexts/theme.context';

interface ChatMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  timestamp: string;
  proposal?: BudgetActionProposal;
  statusLabel?: string;
  isError?: boolean;
  retryPrompt?: string;
}



const MAX_USER_CHATS = 30;
const getStorageKey = (groupId?: string) => `splitit_ai_chat_session_${groupId || 'global'}`;

// ── Main Flagship AI Chat Screen ────────────────────────────────────────────
export default function AiChatModal() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { currentAccent } = useAppTheme();
  const { currencySymbol } = useCurrency();
  const { groupId, groupName } = useLocalSearchParams<{ groupId?: string; groupName?: string }>();

  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      sender: 'assistant',
      text: `Hello! I am your **SplitIt AI Financial Assistant**.\n\nI have real-time ledger grounding on your groups, spending velocity, debts, and budgets. How can I help you today?`,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    },
  ]);
  const [isSessionLoaded, setIsSessionLoaded] = useState(false);

  // Restore persistent session from AsyncStorage when backed or reopened
  useEffect(() => {
    let isMounted = true;
    const loadSavedSession = async () => {
      try {
        const key = getStorageKey(groupId);
        const saved = await AsyncStorage.getItem(key);
        if (saved && isMounted) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setMessages(parsed);
          }
        }
      } catch {
        // Storage fallback
      } finally {
        if (isMounted) setIsSessionLoaded(true);
      }
    };
    loadSavedSession();
    return () => {
      isMounted = false;
    };
  }, [groupId]);

  const [isStreaming, setIsStreaming] = useState(false);
  const [streamStage, setStreamStage] = useState<string | null>(null);
  const [arePillsDismissed, setArePillsDismissed] = useState(false);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [isInfoModalVisible, setIsInfoModalVisible] = useState(false);

  const scrollViewRef = useRef<ScrollViewInstance>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const scrollTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const isNearBottomRef = useRef(true);
  const messagesRef = useRef<ChatMessage[]>(messages);
  messagesRef.current = messages;
  const isSessionLoadedRef = useRef(isSessionLoaded);
  isSessionLoadedRef.current = isSessionLoaded;

  const clearScrollTimers = useCallback(() => {
    scrollTimersRef.current.forEach((timer) => clearTimeout(timer));
    scrollTimersRef.current = [];
  }, []);

  // Persist session changes to AsyncStorage once settled (avoid writing every streamed token)
  useEffect(() => {
    if (!isSessionLoaded || isStreaming) return;
    const key = getStorageKey(groupId);
    if (messages.length > 0) {
      AsyncStorage.setItem(key, JSON.stringify(messages)).catch(() => {});
    }
  }, [messages, isSessionLoaded, isStreaming, groupId]);

  // Abort active stream, clear timers, and flush chat history on unmount
  useEffect(() => {
    return () => {
      clearScrollTimers();
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }
      if (isSessionLoadedRef.current && messagesRef.current.length > 0) {
        AsyncStorage.setItem(getStorageKey(groupId), JSON.stringify(messagesRef.current)).catch(() => {});
      }
    };
  }, [groupId, clearScrollTimers]);

  const userChatCount = useMemo(
    () =>
      messages.filter((m, idx) => m.sender === 'user' && !messages[idx + 1]?.isError).length,
    [messages]
  );
  const isSessionLimitReached = userChatCount >= MAX_USER_CHATS;

  const { height: keyboardHeight } = useReanimatedKeyboardAnimation();
  const animatedScrollContainerStyle = useAnimatedStyle(() => ({
    marginBottom: -keyboardHeight.value,
  }));

  const scrollToEndThrottled = useCallback(
    (force = false) => {
      if (!force && !isNearBottomRef.current) return;
      clearScrollTimers();
      scrollViewRef.current?.scrollToEnd({ animated: true });
      const t1 = setTimeout(() => {
        if (force || isNearBottomRef.current) {
          scrollViewRef.current?.scrollToEnd({ animated: true });
        }
      }, 60);
      const t2 = setTimeout(() => {
        if (force || isNearBottomRef.current) {
          scrollViewRef.current?.scrollToEnd({ animated: true });
        }
      }, 200);
      scrollTimersRef.current.push(t1, t2);
    },
    [clearScrollTimers]
  );

  // Synchronized Keyboard Listener for auto-scrolling
  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const showSub = Keyboard.addListener(showEvent, () => {
      scrollToEndThrottled(false);
    });

    return () => {
      showSub.remove();
    };
  }, [scrollToEndThrottled]);

  // Starter Cards for Empty / Welcome State
  const starterCards = useMemo(
    () => [
      {
        id: 'owe',
        title: 'Who owes what?',
        description: 'Audit simplified debt balances across all groups',
        prompt: 'How much do I owe, and who owes me money right now?',
        icon: Scale,
        accentColor: currentAccent.primary,
        badgeBg: `${currentAccent.primary}20`,
      },
      {
        id: 'budget',
        title: 'Suggest budget cuts',
        description: groupName ? `Optimize caps for ${groupName}` : 'Auto-balance group categories to stay under limit',
        prompt: groupName ? `Suggest budget cuts for ${groupName}` : 'Suggest budget cuts for my groups',
        icon: TrendingDown,
        accentColor: THEME.colors.aiLight,
        badgeBg: 'rgba(139, 92, 246, 0.12)',
      },
      {
        id: 'expenses',
        title: 'Largest expenses',
        description: 'Detect high-ticket transactions & unusual spikes',
        prompt: 'What was our largest expense this month?',
        icon: Receipt,
        accentColor: THEME.colors.warning,
        badgeBg: 'rgba(245, 158, 11, 0.12)',
      },
      {
        id: 'trend',
        title: 'Spending velocity',
        description: 'Analyze burn rate and category breakdown timeline',
        prompt: "What's our spending trend this month vs last month?",
        icon: TrendingUp,
        accentColor: THEME.colors.infoLight,
        badgeBg: 'rgba(56, 189, 248, 0.12)',
      },
    ],
    [groupName, currentAccent.primary]
  );

  // Compact Follow-Up Chips for ongoing conversation
  const followUpChips = useMemo(
    () => [
      { label: 'Who owes what?', icon: Scale, prompt: 'How much do I owe, and who owes me right now?' },
      { label: 'Budget cuts', icon: TrendingDown, prompt: groupName ? `Suggest budget cuts for ${groupName}` : 'Suggest budget cuts for my groups' },
      { label: 'Top expenses', icon: Receipt, prompt: 'What was our largest expense this month?' },
      { label: 'Spending velocity', icon: TrendingUp, prompt: "What's our spending trend this month vs last month?" },
    ],
    [groupName]
  );

  const handleStop = useCallback(() => {
    haptics.tap();
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsStreaming(false);
    setStreamStage(null);
  }, []);

  const handleSend = async (promptToSend?: string, retryAssistantId?: string) => {
    const text = (promptToSend || input).trim();
    if (!text || isStreaming) return;

    if (!retryAssistantId && isSessionLimitReached) {
      haptics.warning();
      Alert.alert(
        'Session Limit Reached',
        'You have reached the maximum session length of 30 chats. Please clear this conversation to start a new session.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Start New Session', onPress: handleStartNewSession },
        ]
      );
      return;
    }

    haptics.tap();
    if (!retryAssistantId) {
      setInput('');
    }
    isNearBottomRef.current = true;

    const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const assistantMsgId = retryAssistantId || `msg_${Date.now() + 1}`;
    const nextMessages: ChatMessage[] = retryAssistantId
      ? messages.map((m) =>
          m.id === retryAssistantId
            ? { ...m, text: '', isError: false, retryPrompt: undefined, timestamp: timeStr }
            : m
        )
      : [
          ...messages,
          { id: `msg_${Date.now()}`, sender: 'user', text, timestamp: timeStr },
          { id: assistantMsgId, sender: 'assistant', text: '', timestamp: timeStr },
        ];
    setMessages(nextMessages);
    scrollToEndThrottled(true);

    setIsStreaming(true);
    setStreamStage('Searching ledger & expenses...');

    const controller = new AbortController();
    abortControllerRef.current = controller;

    // Exclude errored turns and the blank assistant placeholder from backend history
    const historySource = nextMessages.filter(
      (m) => m.id !== assistantMsgId && !m.isError && m.text.trim().length > 0
    );
    const historyPayload = historySource.slice(-6).map((m) => ({
      role: m.sender === 'user' ? ('user' as const) : ('assistant' as const),
      content: m.text,
    }));

    try {
      let receivedAnyOutput = false;
      await aiService.streamChat(
        text,
        groupId,
        (token) => {
          if (token) receivedAnyOutput = true;
          setStreamStage(null);
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantMsgId ? { ...m, text: m.text + token, isError: false } : m
            )
          );
        },
        (proposal) => {
          receivedAnyOutput = true;
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantMsgId ? { ...m, proposal, isError: false } : m))
          );
        },
        (status) => {
          setStreamStage(status.message);
        },
        controller.signal,
        historyPayload
      );
      if (controller.signal.aborted) {
        setMessages((prev) =>
          prev.filter((m) => !(m.id === assistantMsgId && !m.text.trim()))
        );
      } else if (!receivedAnyOutput) {
        haptics.error();
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId && !m.text.trim()
              ? {
                  ...m,
                  text: 'No response received from SplitIt AI. Please try again.',
                  isError: true,
                  retryPrompt: text,
                }
              : m
          )
        );
      }
    } catch (err) {
      haptics.error();
      const errMessage =
        err instanceof Error && err.message
          ? err.message
          : 'Unable to reach SplitIt AI right now. Check your connection and try again.';
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantMsgId && !m.text.trim()
            ? { ...m, text: errMessage, isError: true, retryPrompt: text }
            : m
        )
      );
    } finally {
      setIsStreaming(false);
      setStreamStage(null);
      abortControllerRef.current = null;
    }
  };

  const handleApplyProposal = async (proposalId: string, proposalGroupId?: string) => {
    const applied = await aiService.applyBudgetProposal(proposalId, proposalGroupId || groupId);
    if (!applied) {
      haptics.error();
      Alert.alert(
        'Action Failed',
        'Could not apply this budget proposal. Please check your connection and try again.'
      );
      return;
    }
    haptics.saveSuccess();

    setMessages((prev) =>
      prev.map((m) =>
        m.proposal?.id === proposalId
          ? {
              ...m,
              proposal: { ...m.proposal, status: 'applied' },
            }
          : m
      )
    );
  };

  const handleCopyMessage = async (msgId: string, text: string) => {
    await Clipboard.setStringAsync(text);
    haptics.saveSuccess();
    setCopiedMsgId(msgId);
    setTimeout(() => setCopiedMsgId(null), 2000);
  };

  const handleStartNewSession = async () => {
    haptics.confirm();
    handleStop();
    const resetMessages: ChatMessage[] = [
      {
        id: `welcome_${Date.now()}`,
        sender: 'assistant',
        text: 'New session started. How can I assist your ledger or budgets today?',
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      },
    ];
    setMessages(resetMessages);
    setArePillsDismissed(false);
    const key = getStorageKey(groupId);
    await AsyncStorage.removeItem(key).catch(() => {});
  };

  const handleClearHistory = () => {
    Alert.alert(
      'Clear Conversation',
      'Are you sure you want to clear this conversation and start a fresh session?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear & Restart',
          style: 'destructive',
          onPress: async () => {
            haptics.destructive();
            handleStop();
            const resetMessages: ChatMessage[] = [
              {
                id: `welcome_${Date.now()}`,
                sender: 'assistant',
                text: 'Chat history cleared. How can I assist your ledger or budgets today?',
                timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
              },
            ];
            setMessages(resetMessages);
            setArePillsDismissed(false);
            const key = getStorageKey(groupId);
            await AsyncStorage.removeItem(key).catch(() => {});
          },
        },
      ]
    );
  };

  useEffect(() => {
    scrollToEndThrottled(false);
  }, [messages, isStreaming, scrollToEndThrottled]);

  // Show inline follow-up chips when conversation is active and not dismissed
  const showFollowUpChips =
    messages.length > 1 &&
    !isStreaming &&
    !arePillsDismissed &&
    !isSessionLimitReached;

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <View style={styles.keyboardContainer}>
        {/* ── Flagship Header (Dragger removed, clean elevated branding) ─── */}
        <View style={styles.header}>
          <TouchableOpacity
            onPress={() => {
              haptics.tap();
              router.back();
            }}
            style={styles.headerIconButton}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            accessibilityLabel="Close"
          >
            <X size={18} color={THEME.colors.textSecondary} />
          </TouchableOpacity>

          <View style={styles.headerCenter}>
            <View style={styles.headerTitleRow}>
              <QuantumLogo size={20} color={THEME.colors.aiLight} glowColor={currentAccent.primary} style={{ marginRight: 8 }} />
              <Text style={styles.headerTitle}>SplitIt AI</Text>
              {groupName ? (
                <View style={styles.headerGroupBadge}>
                  <Text style={styles.headerGroupBadgeText} numberOfLines={1}>in {groupName}</Text>
                </View>
              ) : null}
            </View>
          </View>

          <View style={styles.headerRightActions}>
            {userChatCount > 0 && (
              <View style={[styles.sessionBadge, isSessionLimitReached && styles.sessionBadgeLimit]}>
                <Text style={[styles.sessionBadgeText, isSessionLimitReached && styles.sessionBadgeTextLimit]}>
                  {userChatCount}/{MAX_USER_CHATS}
                </Text>
              </View>
            )}

            <TouchableOpacity
              onPress={() => {
                haptics.tap();
                setIsInfoModalVisible(true);
              }}
              style={styles.headerIconButton}
              accessibilityLabel="Assistant Info"
            >
              <Info size={17} color={THEME.colors.textSecondary} />
            </TouchableOpacity>

            <TouchableOpacity
              onPress={handleClearHistory}
              style={styles.headerIconButton}
              accessibilityLabel="Clear history"
            >
              <Trash2 size={16} color={THEME.colors.textMuted} />
            </TouchableOpacity>
          </View>
        </View>

        {/* ── Messages Feed ─────────────────────────────────────────────── */}
        <Animated.View style={[styles.messagesContainer, animatedScrollContainerStyle]}>
          <ScrollView
            ref={scrollViewRef}
            style={styles.messagesScroll}
            contentContainerStyle={styles.messagesContent}
            showsVerticalScrollIndicator={false}
            keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
            keyboardShouldPersistTaps="handled"
            scrollEventThrottle={32}
            onScroll={(e) => {
              const { contentOffset, layoutMeasurement, contentSize } = e.nativeEvent;
              isNearBottomRef.current =
                contentOffset.y + layoutMeasurement.height >= contentSize.height - 96;
            }}
            onContentSizeChange={() => scrollToEndThrottled(false)}
          >
          {/* Welcome State: Full Flagship Hero Starter Cards Grid */}
          {messages.length <= 1 && (
            <View style={styles.welcomeHeroContainer}>
              <View style={styles.heroSparkleBadge}>
                <Sparkles size={24} color={currentAccent.primary} />
              </View>
              <Text style={styles.heroTitle}>Financial Intelligence</Text>
              <Text style={styles.heroSubtitle}>
                Real-time ledger context on your balances, debts, and budgets with zero math hallucinations.
              </Text>

              <View style={styles.starterGrid}>
                {starterCards.map((card) => {
                  const CardIcon = card.icon;
                  return (
                    <TouchableOpacity
                      key={card.id}
                      style={styles.starterCard}
                      onPress={() => handleSend(card.prompt)}
                      activeOpacity={0.75}
                      disabled={isStreaming}
                    >
                      <View style={styles.starterCardHeader}>
                        <View style={[styles.starterIconBadge, { backgroundColor: card.badgeBg }]}>
                          <CardIcon size={16} color={card.accentColor} />
                        </View>
                        <ArrowRight size={14} color={THEME.colors.textMuted} />
                      </View>
                      <Text style={styles.starterCardTitle}>{card.title}</Text>
                      <Text style={styles.starterCardDesc} numberOfLines={2}>
                        {card.description}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          )}

            {/* Messages Flow */}
            {messages.map((msg) => {
              const isUser = msg.sender === 'user';
              return (
                <View
                  key={msg.id}
                  style={[
                    styles.messageRow,
                    isUser ? styles.messageRowUser : styles.messageRowAssistant,
                  ]}
                >
                  {!isUser && (
                    <View style={styles.assistantAvatar}>
                      <Bot size={15} color={THEME.colors.aiLight} />
                    </View>
                  )}

                  <View
                    style={[
                      styles.messageBubble,
                      isUser ? styles.bubbleUser : styles.bubbleAssistant,
                    ]}
                  >
                    {/* In-Bubble Flagship Shining Thinking or Rich AST Markdown */}
                    {!isUser && !msg.text.trim() && isStreaming && msg.id === messages[messages.length - 1]?.id ? (
                      <AiThinkingShine stage={streamStage} />
                    ) : (
                      <AiMarkdownView
                        content={msg.text}
                        isStreaming={isStreaming && msg.id === messages[messages.length - 1]?.id}
                        isUser={isUser}
                      />
                    )}

                    {/* Interactive Budget Action Proposal Card */}
                    {msg.proposal && (
                      <View style={styles.proposalCard}>
                        <View style={styles.proposalHeader}>
                          <View style={styles.proposalHeaderIcon}>
                            <TrendingUp size={15} color={currentAccent.primary} />
                          </View>
                          <View style={styles.proposalHeaderTitles}>
                            <Text style={styles.proposalTitle}>AI Budget Proposal</Text>
                            <Text style={styles.proposalGroupScope}>{msg.proposal.groupName}</Text>
                          </View>
                        </View>

                        <Text style={styles.proposalReasoning}>{msg.proposal.aiReasoning}</Text>

                        <View style={styles.changesList}>
                          {msg.proposal.categoryChanges.map((ch, idx) => (
                            <View key={idx} style={styles.changeItem}>
                              <Text style={styles.changeCategory}>{ch.name}</Text>
                              <View style={styles.changeValues}>
                                <Text style={styles.strikeText}>{currencySymbol}{ch.old.toLocaleString()}</Text>
                                <Text style={styles.arrowSeparator}>➔</Text>
                                <Text
                                  style={[
                                    styles.newAmountText,
                                    { color: ch.diff >= 0 ? currentAccent.primary : THEME.colors.negativeLight },
                                  ]}
                                >
                                  {currencySymbol}{ch.new.toLocaleString()}{' '}
                                  <Text style={styles.diffPill}>
                                    ({ch.diff >= 0 ? `+${currencySymbol}${ch.diff}` : `-${currencySymbol}${Math.abs(ch.diff)}`})
                                  </Text>
                                </Text>
                              </View>
                            </View>
                          ))}
                        </View>

                        {msg.proposal.status === 'applied' ? (
                          <View style={styles.appliedBanner}>
                            <CheckCircle2 size={15} color={currentAccent.primary} />
                            <Text style={styles.appliedText}>Proposal Approved & Applied</Text>
                          </View>
                        ) : (
                          <TouchableOpacity
                            style={[styles.applyButton, { backgroundColor: currentAccent.primary }]}
                            onPress={() => handleApplyProposal(msg.proposal!.id, msg.proposal!.groupId)}
                            activeOpacity={0.85}
                          >
                            <Text style={styles.applyButtonText}>Approve & Apply to Group Ledger</Text>
                            <ArrowRight size={14} color={THEME.colors.primaryForeground} />
                          </TouchableOpacity>
                        )}
                      </View>
                    )}

                    {/* Error Retry Pill for failed responses */}
                    {!isUser && msg.isError && msg.retryPrompt && !isStreaming && (
                      <TouchableOpacity
                        style={styles.retryActionButton}
                        onPress={() => handleSend(msg.retryPrompt, msg.id)}
                        activeOpacity={0.8}
                        accessibilityRole="button"
                        accessibilityLabel="Retry last question"
                      >
                        <RotateCcw size={12} color={currentAccent.primary} />
                        <Text style={[styles.retryActionText, { color: currentAccent.primary }]}>
                          Retry
                        </Text>
                      </TouchableOpacity>
                    )}

                    {/* Message Footer / Copy Action (Hidden during thinking phase) */}
                    {(msg.text.trim().length > 0 || isUser) && (
                      <View style={styles.bubbleFooter}>
                        <Text style={styles.timestampText}>{msg.timestamp}</Text>
                        {!isUser && !msg.isError && msg.text.trim().length > 0 && (
                          <TouchableOpacity
                            onPress={() => handleCopyMessage(msg.id, msg.text)}
                            style={styles.copyAction}
                            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                          >
                            {copiedMsgId === msg.id ? (
                              <View style={styles.copiedBadge}>
                                <Check size={11} color={currentAccent.primary} />
                                <Text style={styles.copiedText}>Copied</Text>
                              </View>
                            ) : (
                              <Copy size={12} color={THEME.colors.textMuted} />
                            )}
                          </TouchableOpacity>
                        )}
                      </View>
                    )}
                  </View>

                  {isUser && (
                    <View style={styles.userAvatar}>
                      <User size={14} color={THEME.colors.text} />
                    </View>
                  )}
                </View>
              );
            })}



            {/* ── Follow-Up Suggestion Chips (Inside Feed) ───────────────── */}
            {showFollowUpChips && (
              <View style={styles.chipsWrapper}>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.chipsScrollContent}
                  keyboardShouldPersistTaps="handled"
                >
                  {followUpChips.map((chip, idx) => {
                    const ChipIcon = chip.icon;
                    return (
                      <TouchableOpacity
                        key={idx}
                        style={styles.chipButton}
                        onPress={() => handleSend(chip.prompt)}
                        activeOpacity={0.7}
                      >
                        <ChipIcon size={12} color={THEME.colors.aiLight} />
                        <Text style={styles.chipText}>{chip.label}</Text>
                      </TouchableOpacity>
                    );
                  })}
                  <TouchableOpacity
                    style={styles.chipDismissButton}
                    onPress={() => {
                      haptics.tap();
                      setArePillsDismissed(true);
                    }}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <X size={12} color={THEME.colors.textMuted} />
                  </TouchableOpacity>
                </ScrollView>
              </View>
            )}
          </ScrollView>
        </Animated.View>

          {/* ── Input Bar Capsule / Session Limit Card ────────────────────── */}
          <KeyboardStickyBottomBar
            insideKeyboardAvoidingView={false}
            bordered
            idlePaddingBottom={8}
            keyboardPaddingBottom={8}
            style={styles.inputContainer}
          >
            {isSessionLimitReached ? (
              <View style={styles.sessionLimitCard}>
                <View style={styles.sessionLimitHeader}>
                  <View style={styles.sessionLimitIcon}>
                    <Sparkles size={16} color={THEME.colors.warning} />
                  </View>
                  <View style={styles.sessionLimitTextCol}>
                    <Text style={styles.sessionLimitTitle}>Session limit reached (30/30)</Text>
                    <Text style={styles.sessionLimitDesc}>
                      Clear this conversation to start a fresh AI session with full ledger grounding.
                    </Text>
                  </View>
                </View>
                <TouchableOpacity
                  style={[styles.startNewSessionBtn, { backgroundColor: currentAccent.primary }]}
                  onPress={handleStartNewSession}
                  activeOpacity={0.85}
                >
                  <Trash2 size={13} color={THEME.colors.primaryForeground} />
                  <Text style={styles.startNewSessionBtnText}>Start New Session</Text>
                </TouchableOpacity>
              </View>
            ) : (
            <View style={styles.inputCapsule}>
              <TextInput
                style={styles.textInput}
                placeholder="Ask about spending, debts, budgets..."
                placeholderTextColor={THEME.colors.textMuted}
                value={input}
                onChangeText={setInput}
                multiline
                maxLength={800}
                onFocus={() => {
                  scrollToEndThrottled(true);
                }}
              />

              {input.length > 0 && !isStreaming && (
                <TouchableOpacity
                  onPress={() => setInput('')}
                  style={styles.clearInputButton}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <X size={14} color={THEME.colors.textMuted} />
                </TouchableOpacity>
              )}

              {isStreaming ? (
                <TouchableOpacity
                  style={styles.stopButton}
                  onPress={handleStop}
                  activeOpacity={0.85}
                  accessibilityLabel="Stop generation"
                >
                  <Square size={13} color={THEME.colors.text} fill={THEME.colors.text} />
                </TouchableOpacity>
              ) : (
                <TouchableOpacity
                  style={[
                    styles.sendButton,
                    input.trim()
                      ? { backgroundColor: currentAccent.primary, shadowColor: currentAccent.primary }
                      : styles.sendButtonDisabled,
                  ]}
                  onPress={() => handleSend()}
                  disabled={!input.trim()}
                  activeOpacity={0.85}
                >
                  <Send
                    size={15}
                    color={input.trim() ? THEME.colors.primaryForeground : THEME.colors.textMuted}
                  />
                </TouchableOpacity>
              )}
            </View>
            )}
          </KeyboardStickyBottomBar>

      {/* ── Financial Assistant Info Modal ─────────────────────────────── */}
      <Modal
        visible={isInfoModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setIsInfoModalVisible(false)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setIsInfoModalVisible(false)}
        >
          <View style={styles.infoModalCard}>
            <View style={styles.infoModalHeader}>
              <View style={styles.infoModalIconBadge}>
                <Sparkles size={18} color={currentAccent.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.infoModalTitle}>Private Financial Intelligence</Text>
                <Text style={styles.infoModalSubtitle}>RAG Grounded · Zero Math Hallucinations</Text>
              </View>
              <TouchableOpacity
                onPress={() => setIsInfoModalVisible(false)}
                style={styles.infoModalCloseButton}
              >
                <X size={18} color={THEME.colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <View style={styles.infoList}>
              <View style={styles.infoRow}>
                <Calculator size={16} color={THEME.colors.success} style={styles.infoRowIcon} />
                <View style={styles.infoRowContent}>
                  <Text style={styles.infoRowTitle}>Zero Math Hallucinations</Text>
                  <Text style={styles.infoRowDesc}>
                    Balances, debts, and cuts are computed strictly server-side from your ledger. The AI never guesses numbers.
                  </Text>
                </View>
              </View>

              <View style={styles.infoRow}>
                <Database size={16} color={THEME.colors.infoLight} style={styles.infoRowIcon} />
                <View style={styles.infoRowContent}>
                  <Text style={styles.infoRowTitle}>Semantic Vector Search</Text>
                  <Text style={styles.infoRowDesc}>
                    Transactions are indexed with vectors, retrieving context by financial meaning before answering.
                  </Text>
                </View>
              </View>

              <View style={styles.infoRow}>
                <ShieldCheck size={16} color={THEME.colors.aiLight} style={styles.infoRowIcon} />
                <View style={styles.infoRowContent}>
                  <Text style={styles.infoRowTitle}>Private by Design</Text>
                  <Text style={styles.infoRowDesc}>
                    Ledger facts never leave your account scope. History is strictly private and never used to train public models.
                  </Text>
                </View>
              </View>

              <View style={styles.infoRow}>
                <Cpu size={16} color={THEME.colors.warning} style={styles.infoRowIcon} />
                <View style={styles.infoRowContent}>
                  <Text style={styles.infoRowTitle}>How It Operates</Text>
                  <Text style={styles.infoRowDesc}>
                    Question ➔ Server calculates ledger facts ➔ Semantic retrieval ➔ AI synthesizes answer ➔ Live SSE stream.
                  </Text>
                </View>
              </View>
            </View>
          </View>
        </TouchableOpacity>
      </Modal>
      </View>
    </SafeAreaView>
  );
}

// ── Flagship Dark Theme Styles ──────────────────────────────────────────────
const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: THEME.colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.06)',
    backgroundColor: THEME.colors.background,
  },
  headerIconButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: THEME.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.06)',
  },
  headerCenter: {
    flex: 1,
    marginLeft: 12,
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  aiGlowDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: THEME.colors.primary,
    shadowColor: THEME.colors.primary,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.9,
    shadowRadius: 5,
    elevation: 4,
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: THEME.colors.text,
    letterSpacing: -0.3,
  },
  headerGroupBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  headerGroupBadgeText: {
    fontSize: 11,
    fontWeight: '600',
    color: THEME.colors.textSecondary,
    maxWidth: 120,
  },
  sessionBadge: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  sessionBadgeLimit: {
    backgroundColor: 'rgba(245, 158, 11, 0.15)',
    borderColor: 'rgba(245, 158, 11, 0.3)',
  },
  sessionBadgeText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: THEME.colors.textSecondary,
  },
  sessionBadgeTextLimit: {
    color: THEME.colors.warning,
  },
  sessionLimitCard: {
    backgroundColor: THEME.colors.surfaceElevated,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.3)',
    padding: 12,
    gap: 10,
  },
  sessionLimitHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  sessionLimitIcon: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(245, 158, 11, 0.15)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sessionLimitTextCol: {
    flex: 1,
  },
  sessionLimitTitle: {
    fontSize: 12.5,
    fontWeight: '700',
    color: THEME.colors.text,
  },
  sessionLimitDesc: {
    fontSize: 11,
    color: THEME.colors.textMuted,
    marginTop: 2,
    lineHeight: 15,
  },
  startNewSessionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 36,
    borderRadius: 10,
    paddingHorizontal: 14,
  },
  startNewSessionBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: THEME.colors.primaryForeground,
  },
  headerRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  keyboardContainer: {
    flex: 1,
    backgroundColor: THEME.colors.background,
  },
  innerContentWrapper: {
    flex: 1,
  },
  messagesContainer: {
    flex: 1,
  },
  messagesScroll: {
    flex: 1,
  },
  messagesContent: {
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 20,
    gap: 14,
  },
  // Welcome State - Full Grid
  welcomeHeroContainer: {
    alignItems: 'center',
    paddingVertical: 16,
    paddingHorizontal: 6,
  },
  heroSparkleBadge: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(28, 194, 159, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(28, 194, 159, 0.25)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  heroTitle: {
    fontSize: 20,
    fontWeight: '900',
    color: THEME.colors.text,
    letterSpacing: -0.4,
    textAlign: 'center',
  },
  heroSubtitle: {
    fontSize: 12,
    color: THEME.colors.textSecondary,
    textAlign: 'center',
    lineHeight: 18,
    marginTop: 6,
    marginBottom: 20,
    maxWidth: 320,
  },
  starterGrid: {
    width: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  starterCard: {
    width: '48.5%',
    backgroundColor: THEME.colors.surface,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    borderRadius: THEME.radius.lg,
    padding: 12,
  },
  starterCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  starterIconBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  starterCardTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: THEME.colors.text,
    marginBottom: 4,
  },
  starterCardDesc: {
    fontSize: 11,
    color: THEME.colors.textMuted,
    lineHeight: 15,
  },
  // Welcome State - Compact Bar When Keyboard is Active
  compactWelcomeContainer: {
    backgroundColor: THEME.colors.surface,
    borderRadius: THEME.radius.md,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.07)',
    paddingVertical: 8,
    paddingHorizontal: 10,
    marginBottom: 6,
    gap: 6,
  },
  compactWelcomeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  compactWelcomeTitle: {
    fontSize: 11,
    fontWeight: '700',
    color: THEME.colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  compactChipsRow: {
    gap: 6,
    paddingVertical: 2,
  },
  compactStarterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: THEME.colors.surfaceElevated,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: THEME.radius.full,
  },
  compactStarterChipText: {
    fontSize: 11,
    color: THEME.colors.text,
    fontWeight: '600',
  },
  // Messages Flow
  messageRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'flex-start',
  },
  messageRowUser: {
    justifyContent: 'flex-end',
  },
  messageRowAssistant: {
    justifyContent: 'flex-start',
  },
  assistantAvatar: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(139, 92, 246, 0.15)',
    borderWidth: 1,
    borderColor: 'rgba(139, 92, 246, 0.3)',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  userAvatar: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: THEME.colors.surfaceElevated,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  messageBubble: {
    maxWidth: '82%',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 18,
  },
  // User bubble: Sharp edge moved to TOP-RIGHT pointing to user avatar
  bubbleUser: {
    backgroundColor: THEME.colors.surfaceElevated,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    borderRadius: 18,
    borderTopRightRadius: 4,
    borderBottomRightRadius: 18,
    borderTopLeftRadius: 18,
    borderBottomLeftRadius: 18,
  },
  // Assistant bubble: Sharp edge moved to TOP-LEFT pointing to bot avatar
  bubbleAssistant: {
    backgroundColor: THEME.colors.surface,
    borderWidth: 1,
    borderColor: 'rgba(139, 92, 246, 0.22)',
    borderRadius: 18,
    borderTopLeftRadius: 4,
    borderBottomLeftRadius: 18,
    borderTopRightRadius: 18,
    borderBottomRightRadius: 18,
  },
  // Rich Markdown Text Formatting
  richContentContainer: {
    gap: 4,
  },
  paragraphRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  paragraphSpacer: {
    height: 6,
  },
  messageText: {
    fontSize: 13.5,
    color: THEME.colors.text,
    lineHeight: 20,
  },
  boldText: {
    fontWeight: '800',
    color: THEME.colors.text,
  },
  currencyHighlight: {
    fontWeight: '800',
    color: THEME.colors.primaryLight,
  },
  bulletRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginVertical: 2,
  },
  bulletDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: THEME.colors.aiLight,
    marginTop: 8,
  },
  bulletTextContainer: {
    flex: 1,
  },
  messageHeading: {
    fontSize: 14.5,
    fontWeight: '900',
    color: THEME.colors.text,
    marginTop: 6,
    marginBottom: 2,
    letterSpacing: -0.2,
  },
  typewriterCursor: {
    fontSize: 14,
    color: THEME.colors.aiLight,
    fontWeight: '900',
    marginLeft: 2,
  },
  bubbleFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 6,
    paddingTop: 4,
  },
  timestampText: {
    fontSize: 10,
    color: THEME.colors.textMuted,
    fontWeight: '500',
  },
  copyAction: {
    padding: 2,
  },
  copiedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: 'rgba(28, 194, 159, 0.1)',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
  },
  copiedText: {
    fontSize: 9.5,
    fontWeight: '700',
    color: THEME.colors.primary,
  },
  retryActionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    marginTop: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: THEME.radius.full,
    backgroundColor: THEME.colors.surfaceElevated,
    borderWidth: 1,
    borderColor: THEME.colors.hairlineLight,
  },
  retryActionText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  // Budget Proposal Card
  proposalCard: {
    marginTop: 10,
    backgroundColor: THEME.colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: 'rgba(28, 194, 159, 0.25)',
    borderRadius: THEME.radius.md,
    padding: 12,
    gap: 8,
  },
  proposalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  proposalHeaderIcon: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: 'rgba(28, 194, 159, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  proposalHeaderTitles: {
    flex: 1,
  },
  proposalTitle: {
    fontSize: 12.5,
    fontWeight: '800',
    color: THEME.colors.text,
  },
  proposalGroupScope: {
    fontSize: 10,
    color: THEME.colors.textMuted,
  },
  proposalReasoning: {
    fontSize: 11.5,
    color: THEME.colors.textSecondary,
    lineHeight: 16,
  },
  changesList: {
    gap: 6,
    backgroundColor: 'rgba(0, 0, 0, 0.2)',
    borderRadius: THEME.radius.sm,
    padding: 8,
  },
  changeItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  changeCategory: {
    fontSize: 11.5,
    color: THEME.colors.text,
    fontWeight: '600',
  },
  changeValues: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  strikeText: {
    textDecorationLine: 'line-through',
    color: THEME.colors.textMuted,
    fontSize: 11,
  },
  arrowSeparator: {
    color: THEME.colors.textMuted,
    fontSize: 10,
  },
  newAmountText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  diffPill: {
    fontSize: 10,
    fontWeight: '600',
  },
  applyButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: THEME.colors.primary,
    paddingVertical: 9,
    borderRadius: THEME.radius.sm,
    marginTop: 4,
  },
  applyButtonText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: THEME.colors.primaryForeground,
  },
  appliedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: 'rgba(16, 185, 129, 0.12)',
    paddingVertical: 7,
    borderRadius: THEME.radius.sm,
    marginTop: 4,
  },
  appliedText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: THEME.colors.primary,
  },
  // Thinking Indicator
  thinkingContainer: {
    paddingLeft: 36,
    marginVertical: 4,
  },
  thinkingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    alignSelf: 'flex-start',
    backgroundColor: THEME.colors.surface,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: THEME.radius.full,
    borderWidth: 1,
    borderColor: 'rgba(139, 92, 246, 0.25)',
  },
  thinkingText: {
    fontSize: 11.5,
    color: THEME.colors.aiLight,
    fontWeight: '500',
  },
  // Follow-Up Chips (Inside Feed)
  chipsWrapper: {
    paddingVertical: 4,
    marginVertical: 4,
  },
  chipsScrollContent: {
    paddingHorizontal: 0,
    gap: 8,
    alignItems: 'center',
  },
  chipButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: THEME.colors.surface,
    borderWidth: 1,
    borderColor: 'rgba(139, 92, 246, 0.22)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: THEME.radius.full,
  },
  chipText: {
    fontSize: 11.5,
    color: THEME.colors.textSecondary,
    fontWeight: '600',
  },
  chipDismissButton: {
    padding: 6,
    marginLeft: 2,
  },
  // Input Bar
  inputContainer: {
    paddingHorizontal: 14,
    paddingTop: 8,
  },
  inputCapsule: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    backgroundColor: THEME.colors.surface,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    borderRadius: 24,
    paddingHorizontal: 12,
    paddingVertical: 4,
    gap: 8,
  },
  textInput: {
    flex: 1,
    fontSize: 14,
    color: THEME.colors.text,
    minHeight: 40,
    maxHeight: 110,
    paddingTop: Platform.OS === 'ios' ? 10 : 8,
    paddingBottom: Platform.OS === 'ios' ? 10 : 8,
  },
  clearInputButton: {
    padding: 6,
    alignSelf: 'center',
  },
  sendButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: THEME.colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  sendButtonDisabled: {
    backgroundColor: THEME.colors.surfaceElevated,
  },
  stopButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: THEME.colors.critical,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  // Info Modal
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.75)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  infoModalCard: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: THEME.colors.surface,
    borderRadius: THEME.radius.xl,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    padding: 20,
    gap: 16,
  },
  infoModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.08)',
  },
  infoModalIconBadge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(28, 194, 159, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoModalTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: THEME.colors.text,
  },
  infoModalSubtitle: {
    fontSize: 10.5,
    color: THEME.colors.textMuted,
    marginTop: 2,
  },
  infoModalCloseButton: {
    padding: 4,
  },
  infoList: {
    gap: 14,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  infoRowIcon: {
    marginTop: 2,
  },
  infoRowContent: {
    flex: 1,
  },
  infoRowTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: THEME.colors.text,
    marginBottom: 2,
  },
  infoRowDesc: {
    fontSize: 11,
    color: THEME.colors.textSecondary,
    lineHeight: 15,
  },
});
