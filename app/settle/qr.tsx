import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Alert,
  AppState,
  AppStateStatus,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter, useNavigation } from 'expo-router';
import { X, Copy, Check, ShieldCheck, ArrowRight, Smartphone } from 'lucide-react-native';
import QRCode from 'react-native-qrcode-svg';
import { THEME } from '../../src/constants/theme';
import { buildUpiUrl, copyToClipboard, launchUpiPayment } from '../../src/utils/upi';
import { settlementService } from '../../src/services/settlement.service';
import { groupService } from '../../src/services/group.service';
import { useAuth } from '../../src/contexts/auth.context';
import { useAppTheme } from '../../src/contexts/theme.context';
import { useNetwork } from '../../src/contexts/network.context';
import { haptics } from '../../src/services/haptics.service';
import { PrimaryActionButton } from '@/components/common/PrimaryActionButton';
import { BRAND_QR_BADGE } from '../../src/components/brand/QuantumLogo';
import { useCurrency } from '../../src/contexts/currency.context';

export default function UpiQrModal() {
  const router = useRouter();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const { currentAccent } = useAppTheme();
  const { requireOnline } = useNetwork();
  const { currencyCode, formatCurrency } = useCurrency();
  const params = useLocalSearchParams<{
    groupId?: string;
    groupName?: string;
    payerId?: string;
    payerName?: string;
    payeeId?: string;
    payeeName?: string;
    upiId?: string;
    amount?: string;
    notes?: string;
  }>();

  const payerId = params.payerId || user?.id || '';
  const payerName = params.payerName || user?.name || 'You';
  const payeeId = params.payeeId || '';
  const payeeName = params.payeeName || 'Recipient';
  const upiId = params.upiId?.trim() || '';
  const amount = Math.round((parseFloat(params.amount || '0') || 0) * 100) / 100;
  const notes = params.notes || 'SplitIt settlement';

  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(false);
  const isSubmittingRef = useRef(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isWaitingUpiReturnRef = useRef(false);
  const wentToBackgroundRef = useRef(false);
  const prevAppStateRef = useRef<AppStateStatus>((AppState.currentState || 'active') as AppStateStatus);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  // Guard: if opened with no payeeId and no groupId this is a self-preview
  // context — redirect to the dedicated My QR screen instead.
  useEffect(() => {
    if (!params.payeeId && !params.groupId) {
      router.replace('/settings/my-qr');
    }
  }, [params.payeeId, params.groupId, router]);

  const isPayeeViewer = Boolean(payeeId && user?.id && payeeId === user.id);
  const hasUpiId = Boolean(upiId && upiId.includes('@') && !isPayeeViewer);

  const upiUrl = hasUpiId
    ? buildUpiUrl({
        upiId,
        payeeName,
        amount,
        notes,
      })
    : '';

  const showCopiedBadge = useCallback(() => {
    setCopied(true);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopied(false), 2500);
  }, []);

  const handleCopy = async () => {
    if (!hasUpiId) return;
    const success = await copyToClipboard(upiId);
    if (success) {
      showCopiedBadge();
    } else {
      haptics.error();
      Alert.alert('Copy Failed', `Could not copy automatically. UPI ID: ${upiId}`);
    }
  };

  const navigateBackToOrigin = useCallback(() => {
    const routeCount = navigation.getState()?.routes?.length || 0;
    if (routeCount >= 3 && router.canDismiss()) {
      router.dismiss(2);
    } else if (params.groupId) {
      router.replace(`/groups/${params.groupId}`);
    } else if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)/groups');
    }
  }, [navigation, params.groupId, router]);

  const handleConfirmPaid = useCallback(async () => {
    if (isSubmittingRef.current) return;
    if (!requireOnline('record this payment')) return;
    if (amount <= 0) {
      Alert.alert('Invalid Amount', 'Settlement amount must be greater than 0.');
      return;
    }
    if (isPayeeViewer) {
      Alert.alert('Invalid Settlement', 'You cannot record a payment to yourself.');
      return;
    }
    isSubmittingRef.current = true;
    haptics.tap();
    setLoading(true);

    try {
      const res = await settlementService.recordSettlement({
        groupId: params.groupId || '',
        groupName: params.groupName,
        payerId,
        payerName,
        payeeId,
        payeeName,
        amount,
        method: 'upi',
        notes,
      });

      if (res.success) {
        haptics.settleSuccess();
        if (params.groupId) {
          groupService.getGroupDetails(params.groupId, { forceRefresh: true }).catch(() => {});
        }
        navigateBackToOrigin();
      } else {
        haptics.error();
        Alert.alert('Error', res.error || 'Failed to record settlement');
      }
    } catch (err: any) {
      haptics.error();
      Alert.alert('Error', err?.message || 'Failed to record settlement');
    } finally {
      isSubmittingRef.current = false;
      setLoading(false);
    }
  }, [
    amount,
    isPayeeViewer,
    navigateBackToOrigin,
    notes,
    params.groupId,
    params.groupName,
    payeeId,
    payeeName,
    payerId,
    payerName,
    requireOnline,
  ]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (isWaitingUpiReturnRef.current && nextState !== 'active') {
        wentToBackgroundRef.current = true;
      }
      if (
        nextState === 'active' &&
        isWaitingUpiReturnRef.current &&
        (wentToBackgroundRef.current || prevAppStateRef.current !== 'active')
      ) {
        isWaitingUpiReturnRef.current = false;
        wentToBackgroundRef.current = false;
        haptics.warning();
        Alert.alert(
          'Confirm Payment',
          `Did your UPI payment of ${formatCurrency(amount, { decimals: 2 })} to ${payeeName} complete?`,
          [
            { text: 'Not Yet', style: 'cancel' },
            { text: 'Yes, Record Payment', onPress: handleConfirmPaid },
          ]
        );
      }
      prevAppStateRef.current = nextState;
    });
    return () => sub.remove();
  }, [amount, formatCurrency, handleConfirmPaid, payeeName]);

  const handleOpenUpiApp = async () => {
    if (!hasUpiId || !upiUrl) return;
    if (amount <= 0) {
      Alert.alert('Open-Amount QR', 'Scan the QR code with your UPI app, or go back and enter an amount to launch a UPI app directly.');
      return;
    }
    haptics.tap();
    isWaitingUpiReturnRef.current = true;
    wentToBackgroundRef.current = false;
    const opened = await launchUpiPayment({ upiId, payeeName, amount, notes });
    if (!opened) {
      isWaitingUpiReturnRef.current = false;
      wentToBackgroundRef.current = false;
      const copiedOk = await copyToClipboard(upiId);
      if (copiedOk) {
        showCopiedBadge();
      }
      Alert.alert(
        'UPI App Not Detected',
        `${payeeName}'s UPI ID (${upiId})${copiedOk ? ' has been copied to your clipboard.' : ':'} Open Google Pay, PhonePe, or Paytm to complete the payment.`
      );
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => {
            haptics.tap();
            router.back();
          }}
          style={styles.closeButton}
        >
          <X size={20} color={THEME.colors.textSecondary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle} numberOfLines={1}>Scan UPI QR</Text>
      </View>

      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: 24 + insets.bottom }]} showsVerticalScrollIndicator={false}>
        {/* Recipient & Amount Info */}
        <View style={styles.payeeSection}>
          <Text style={styles.payeeLabel}>PAYING TO</Text>
          <Text style={styles.payeeName}>{payeeName}</Text>
          <Text style={[styles.amountDisplay, { color: currentAccent.primary }]}>
            {amount > 0 ? formatCurrency(amount, { decimals: 2 }) : 'Open Amount'}
          </Text>
          {currencyCode !== 'INR' && hasUpiId && (
            <Text style={styles.qrInstruction}>
              Note: UPI links settle in INR (₹)
            </Text>
          )}
        </View>

        {/* High-Contrast QR Code Card */}
        {isPayeeViewer ? (
          <View style={styles.noUpiCard}>
            <ShieldCheck size={32} color={THEME.colors.warning} />
            <Text style={styles.noUpiTitle}>Cannot Pay Yourself</Text>
            <Text style={styles.noUpiSubtitle}>
              You are selected as the recipient. QR payment codes are only valid when paying another member.
            </Text>
          </View>
        ) : hasUpiId ? (
          <View style={styles.qrCardContainer}>
            <View style={styles.qrWhiteBox}>
              <QRCode
                value={upiUrl}
                size={210}
                color={THEME.colors.palette.black}
                backgroundColor={THEME.colors.palette.white}
                logo={BRAND_QR_BADGE}
                logoSize={46}
                logoBackgroundColor={THEME.colors.background}
                logoBorderRadius={23}
              />
            </View>
            <Text style={styles.qrInstruction}>
              Scan with Google Pay, PhonePe, Paytm, or any UPI app
            </Text>
          </View>
        ) : (
          <View style={styles.noUpiCard}>
            <ShieldCheck size={32} color={THEME.colors.dangerLight} />
            <Text style={styles.noUpiTitle}>UPI VPA Not Configured</Text>
            <Text style={styles.noUpiSubtitle}>
              {payeeName} has not added their UPI ID yet. They can configure it in their profile settings.
            </Text>
          </View>
        )}

        {/* 1-Tap Native UPI Intent Launcher */}
        {hasUpiId && amount > 0 && (
          <TouchableOpacity
            style={[styles.payUpiButton, { backgroundColor: currentAccent.primary }]}
            onPress={handleOpenUpiApp}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Pay with UPI App"
          >
            <Smartphone size={18} color={THEME.colors.primaryForeground} />
            <Text style={styles.payUpiButtonText}>Pay with UPI App (GPay / PhonePe / Paytm)</Text>
          </TouchableOpacity>
        )}

        {/* UPI ID Pill with 1-Tap Copy */}
        {hasUpiId && (
          <View style={styles.upiPillRow}>
            <View style={styles.upiTextContainer}>
              <Text style={styles.upiPillLabel}>UPI ID</Text>
              <Text style={styles.upiPillValue} numberOfLines={1}>
                {upiId}
              </Text>
            </View>
            <TouchableOpacity style={styles.copyButton} onPress={handleCopy} activeOpacity={0.8}>
              {copied ? (
                <>
                  <Check size={14} color={currentAccent.primary} />
                  <Text style={[styles.copyButtonText, { color: currentAccent.primary }]}>Copied</Text>
                </>
              ) : (
                <>
                  <Copy size={14} color={THEME.colors.text} />
                  <Text style={styles.copyButtonText}>Copy ID</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        )}

        {/* Disclaimer */}
        <View style={styles.disclaimerBox}>
          <ShieldCheck size={15} color={THEME.colors.textMuted} />
          <Text style={styles.disclaimerText}>
            Direct peer-to-peer settlement. Funds transfer immediately between linked bank accounts.
          </Text>
        </View>

        {/* Primary Confirmation Action */}
        <PrimaryActionButton
          title={
            amount > 0
              ? `I Have Paid ${formatCurrency(amount, { decimals: 2 })}`
              : 'Enter Amount on Previous Screen'
          }
          onPress={handleConfirmPaid}
          disabled={loading || amount <= 0}
          loading={loading}
          icon={({ color, size }) => <ArrowRight size={size} color={color} />}
          style={{ width: '100%', marginTop: 4 }}
          accessibilityLabel="Confirm Payment"
        />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: THEME.colors.background,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.border,
  },
  closeButton: {
    padding: 6,
  },
  headerTitle: {
    flex: 1,
    marginLeft: 12,
    fontSize: 16,
    fontWeight: '800',
    color: THEME.colors.text,
    textAlign: 'left',
  },
  content: {
    paddingHorizontal: 12,
    paddingVertical: 20,
    alignItems: 'center',
    gap: 20,
  },
  payeeSection: {
    alignItems: 'center',
  },
  payeeLabel: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.2,
    color: THEME.colors.textMuted,
    marginBottom: 2,
  },
  payeeName: {
    fontSize: 18,
    fontWeight: '800',
    color: THEME.colors.text,
  },
  amountDisplay: {
    fontSize: 32,
    fontWeight: '900',
    color: THEME.colors.primary,
    marginTop: 4,
  },
  qrCardContainer: {
    alignItems: 'center',
    backgroundColor: THEME.colors.surface,
    padding: 20,
    borderRadius: THEME.radius.xl,
    borderWidth: 1,
    borderColor: THEME.colors.border,
    width: '100%',
  },
  noUpiCard: {
    alignItems: 'center',
    backgroundColor: THEME.colors.surface,
    padding: 24,
    borderRadius: THEME.radius.xl,
    borderWidth: 1,
    borderColor: THEME.colors.dangerMuted,
    width: '100%',
    gap: 8,
  },
  payUpiButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: THEME.colors.primary,
    borderRadius: THEME.radius.lg,
    paddingVertical: 14,
    paddingHorizontal: 20,
    width: '100%',
    gap: 8,
  },
  payUpiButtonText: {
    fontSize: 14,
    fontWeight: '700',
    color: THEME.colors.primaryForeground,
  },
  noUpiTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: THEME.colors.text,
  },
  noUpiSubtitle: {
    fontSize: 12,
    color: THEME.colors.textMuted,
    textAlign: 'center',
    lineHeight: 18,
  },
  qrWhiteBox: {
    backgroundColor: THEME.colors.palette.white,
    padding: 16,
    borderRadius: THEME.radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qrInstruction: {
    fontSize: 11,
    color: THEME.colors.textSecondary,
    textAlign: 'center',
    marginTop: 14,
    lineHeight: 16,
  },
  upiPillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: THEME.colors.surface,
    borderWidth: 1,
    borderColor: THEME.colors.border,
    borderRadius: THEME.radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    width: '100%',
  },
  upiTextContainer: {
    flex: 1,
  },
  upiPillLabel: {
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 1.2,
    color: THEME.colors.textMuted,
  },
  upiPillValue: {
    fontSize: 13,
    fontWeight: '700',
    color: THEME.colors.text,
    marginTop: 1,
  },
  copyButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: THEME.colors.surfaceElevated,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: THEME.radius.sm,
  },
  copyButtonText: {
    fontSize: 12,
    fontWeight: '700',
    color: THEME.colors.text,
  },
  disclaimerBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: THEME.colors.surfaceSubtle,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: THEME.radius.md,
    borderWidth: 1,
    borderColor: THEME.colors.border,
    width: '100%',
  },
  disclaimerText: {
    fontSize: 11,
    color: THEME.colors.textMuted,
    flex: 1,
    lineHeight: 15,
  },
});
