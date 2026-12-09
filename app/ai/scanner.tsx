import React, { useState, useRef, useCallback, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  type TextInputInstance,
  Image,
  ActivityIndicator,
  Alert,
  Linking,
  ScrollView,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import Animated, { FadeIn, FadeInDown, FadeInUp } from 'react-native-reanimated';
import {
  Camera,
  Image as ImageIcon,
  ChevronRight,
  RotateCcw,
  Pencil,
  Calendar,
  Tag,
  ArrowRight,
  AlertCircle,
  Sparkles,
  ShieldCheck,
} from 'lucide-react-native';

import { THEME } from '../../src/constants/theme';
import { useAppTheme } from '../../src/contexts/theme.context';
import { useCurrency } from '../../src/contexts/currency.context';
import { useNetwork } from '../../src/contexts/network.context';
import { haptics } from '../../src/services/haptics.service';
import { appEventEmitter } from '../../src/services/event-emitter';
import { sanitizeCurrencyAmountInput } from '../../src/utils/expense-normalize';
import { BottomSheetModal } from '../../src/components/common/BottomSheetModal';
import {
  aiService,
  ReceiptScanError,
  ScannedReceiptResult,
} from '../../src/services/ai.service';

type ScannerStep = 'PICKER' | 'PROCESSING' | 'REVIEW' | 'ERROR';

export default function AiReceiptScannerScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ fromExpenseForm?: string }>();
  const isFromExpenseForm = params.fromExpenseForm === '1';
  const { currentAccent } = useAppTheme();
  const { currencySymbol } = useCurrency();
  const { requireOnline } = useNetwork();

  const [step, setStep] = useState<ScannerStep>('PICKER');
  const [capturedImageUri, setCapturedImageUri] = useState<string | null>(null);
  const [processingStage, setProcessingStage] = useState('Analyzing receipt...');
  const [scanResult, setScanResult] = useState<ScannedReceiptResult | null>(null);
  const [scanError, setScanError] = useState<ReceiptScanError | null>(null);

  // Editable review states
  const [merchantInput, setMerchantInput] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const amountInputRef = useRef<TextInputInstance>(null);

  const stageIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const scanRequestTokenRef = useRef(0);

  const clearStageInterval = useCallback(() => {
    if (stageIntervalRef.current) {
      clearInterval(stageIntervalRef.current);
      stageIntervalRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearStageInterval();
      scanRequestTokenRef.current += 1;
    };
  }, [clearStageInterval]);

  const handleClose = useCallback(() => {
    clearStageInterval();
    scanRequestTokenRef.current += 1;
    haptics.tap();
    router.back();
  }, [clearStageInterval, router]);

  const handleProcessImage = useCallback(
    async (uri: string) => {
      const requestToken = ++scanRequestTokenRef.current;
      setCapturedImageUri(uri);
      setStep('PROCESSING');
      setScanResult(null);
      setScanError(null);
      setProcessingStage('Preparing receipt image...');

      const stages = [
        'Scanning receipt structure...',
        'Extracting merchant & totals...',
        'Matching category with SplitIt AI...',
      ];
      let stageIdx = 0;
      clearStageInterval();
      stageIntervalRef.current = setInterval(() => {
        stageIdx = (stageIdx + 1) % stages.length;
        setProcessingStage(stages[stageIdx]);
      }, 1400);

      try {
        const result = await aiService.scanReceipt(uri);
        if (scanRequestTokenRef.current !== requestToken) return;
        clearStageInterval();
        haptics.confirm();
        setScanResult(result);
        setMerchantInput(result.merchant || result.description || 'Receipt');
        setAmountInput(result.amount > 0 ? String(result.amount) : '');
        setStep('REVIEW');
      } catch (err: any) {
        if (scanRequestTokenRef.current !== requestToken) return;
        clearStageInterval();
        haptics.error();
        if (err instanceof ReceiptScanError) {
          setScanError(err);
        } else {
          setScanError(
            new ReceiptScanError(
              'OCR_PARSE_FAILED',
              err?.message || 'Unable to analyze receipt. Please try another image.'
            )
          );
        }
        setStep('ERROR');
      }
    },
    [clearStageInterval]
  );

  const handleLaunchCamera = useCallback(async () => {
    if (!requireOnline('scan a receipt with AI')) return;
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        haptics.error();
        Alert.alert(
          'Camera Permission Required',
          'SplitIt needs camera permission to capture receipt photos. Please enable it in Settings.',
          [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Open Settings',
              onPress: () => Linking.openSettings().catch(() => {}),
            },
          ]
        );
        return;
      }

      haptics.tap();
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        quality: 0.85,
        allowsEditing: false,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        handleProcessImage(result.assets[0].uri);
      }
    } catch (err: any) {
      haptics.error();
      setScanError(
        new ReceiptScanError(
          'IMAGE_PROCESSING_FAILED',
          err?.message || 'Could not launch device camera.'
        )
      );
      setStep('ERROR');
    }
  }, [handleProcessImage, requireOnline]);

  const handleLaunchGallery = useCallback(async () => {
    if (!requireOnline('scan a receipt with AI')) return;
    try {
      haptics.tap();
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.85,
        allowsEditing: false,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        handleProcessImage(result.assets[0].uri);
      }
    } catch (err: any) {
      haptics.error();
      setScanError(
        new ReceiptScanError(
          'IMAGE_PROCESSING_FAILED',
          err?.message || 'Could not open photo library.'
        )
      );
      setStep('ERROR');
    }
  }, [handleProcessImage, requireOnline]);

  const handleResetToPicker = useCallback(() => {
    clearStageInterval();
    scanRequestTokenRef.current += 1;
    haptics.tap();
    setCapturedImageUri(null);
    setScanResult(null);
    setScanError(null);
    setStep('PICKER');
  }, [clearStageInterval]);

  const handleUseInExpense = useCallback(() => {
    if (!scanResult) return;
    haptics.confirm();

    const cleanAmtStr = sanitizeCurrencyAmountInput(amountInput);
    const parsedAmt = cleanAmtStr ? parseFloat(cleanAmtStr) || 0 : 0;
    const finalAmountStr = parsedAmt > 0 ? String(parsedAmt) : '';
    const finalDescription = merchantInput.trim() || scanResult.description || 'Receipt';
    const persistentImageUrl = scanResult.imageUrl || capturedImageUri || '';

    if (isFromExpenseForm) {
      appEventEmitter.emit('RECEIPT_SCANNED', {
        amount: finalAmountStr,
        description: finalDescription,
        category: scanResult.category.sub,
        masterCategory: scanResult.category.master,
        date: scanResult.date,
        receiptImageUrl: persistentImageUrl || undefined,
      });
      router.back();
      return;
    }

    router.replace({
      pathname: '/expenses/new',
      params: {
        ...(finalAmountStr ? { amount: finalAmountStr } : {}),
        description: finalDescription,
        category: scanResult.category.sub,
        ...(scanResult.date ? { date: scanResult.date } : {}),
        ...(persistentImageUrl ? { receiptImageUrl: persistentImageUrl } : {}),
      },
    });
  }, [amountInput, capturedImageUri, isFromExpenseForm, merchantInput, router, scanResult]);

  const handleManualEntry = useCallback(() => {
    haptics.tap();
    if (isFromExpenseForm) {
      router.back();
    } else {
      router.replace('/expenses/new');
    }
  }, [isFromExpenseForm, router]);

  // Dynamic titles and subtitles for bottom sheet
  const sheetTitle =
    step === 'PICKER'
      ? 'Scan Receipt'
      : step === 'PROCESSING'
      ? 'Scanning Receipt'
      : step === 'ERROR'
      ? 'Scan Unsuccessful'
      : 'Receipt Parsed';

  const sheetSubtitle =
    step === 'PICKER'
      ? 'Extract amount and merchant with AI'
      : step === 'PROCESSING'
      ? 'Analyzing line items...'
      : step === 'ERROR'
      ? 'Receipt detection error'
      : 'Review details before adding';

  const sheetHeaderRight =
    step === 'REVIEW' ? (
      <View style={styles.verifiedHeaderBadge}>
        <ShieldCheck size={12} color={THEME.colors.success} />
        <Text style={styles.verifiedHeaderText}>VERIFIED</Text>
      </View>
    ) : undefined;

  return (
    <View style={styles.transparentRoot}>
      <BottomSheetModal
        visible={true}
        onClose={handleClose}
        title={sheetTitle}
        subtitle={sheetSubtitle}
        headerRight={sheetHeaderRight}
        dismissible={step !== 'PROCESSING'}
        showCloseButton={step !== 'PROCESSING'}
        maxHeight={step === 'REVIEW' ? '88%' : '75%'}
      >
        {/* STEP 1: PICKER POPUP (NO-DIV EDITORIAL DESIGN) */}
        {step === 'PICKER' && (
          <Animated.View entering={FadeInDown.duration(200)} style={styles.contentWrap}>
            {/* Camera Option */}
            <TouchableOpacity
              style={styles.optionRow}
              onPress={handleLaunchCamera}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Take receipt photo with camera"
            >
              <View style={styles.optionIconNode}>
                <Camera size={20} color={THEME.colors.text} />
              </View>
              <View style={styles.optionTextCol}>
                <Text style={styles.optionTitle}>Take Photo</Text>
                <Text style={styles.optionSubtitle}>Capture with device camera</Text>
              </View>
              <ChevronRight size={18} color={THEME.colors.textMuted} />
            </TouchableOpacity>

            <View style={styles.hairlineDivider} />

            {/* Gallery Option */}
            <TouchableOpacity
              style={styles.optionRow}
              onPress={handleLaunchGallery}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Choose receipt from photo gallery"
            >
              <View style={styles.optionIconNode}>
                <ImageIcon size={20} color={THEME.colors.text} />
              </View>
              <View style={styles.optionTextCol}>
                <Text style={styles.optionTitle}>Choose from Gallery</Text>
                <Text style={styles.optionSubtitle}>Upload receipt photo or screenshot</Text>
              </View>
              <ChevronRight size={18} color={THEME.colors.textMuted} />
            </TouchableOpacity>

            <View style={styles.hairlineDivider} />

            {/* Minimal Footer Note */}
            <View style={styles.minimalFooter}>
              <Sparkles size={12} color={currentAccent.primary} />
              <Text style={styles.minimalFooterText}>
                Automatic merchant, date & amount detection
              </Text>
            </View>
          </Animated.View>
        )}

        {/* STEP 2: PROCESSING (SLEEK INLINE SPINNER & THUMBNAIL) */}
        {step === 'PROCESSING' && (
          <Animated.View entering={FadeIn.duration(200)} style={styles.processingWrap}>
            {capturedImageUri && (
              <Image
                source={{ uri: capturedImageUri }}
                style={styles.processingThumb}
                resizeMode="cover"
              />
            )}
            <ActivityIndicator
              size="large"
              color={currentAccent.primary}
              style={styles.processingSpinner}
            />
            <Text style={styles.processingTitle}>{processingStage}</Text>
            <Text style={styles.processingSub}>SplitIt AI is analyzing the receipt</Text>

            <TouchableOpacity
              style={styles.cancelProcessingBtn}
              onPress={handleResetToPicker}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Cancel receipt scanning"
            >
              <Text style={styles.cancelProcessingText}>Cancel</Text>
            </TouchableOpacity>
          </Animated.View>
        )}

        {/* STEP 3: FAILED MESSAGE POPUP WITH SLEEK BUTTONS & OPTIONS */}
        {step === 'ERROR' && (
          <Animated.View entering={FadeInUp.duration(220)} style={styles.contentWrap}>
            <View style={styles.errorHero}>
              <View style={styles.errorIconCircle}>
                <AlertCircle size={26} color={THEME.colors.danger} />
              </View>
              <Text style={styles.errorMessageText}>
                {scanError?.message || 'Unable to extract receipt details. Please try again.'}
              </Text>
            </View>

            <View style={styles.hairlineDivider} />

            {/* Sleek Action Buttons & Options */}
            <View style={styles.errorButtonsStack}>
              {capturedImageUri && (
                <TouchableOpacity
                  style={[
                    styles.sleekPrimaryBtn,
                    { backgroundColor: currentAccent.primary },
                  ]}
                  onPress={() => handleProcessImage(capturedImageUri)}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel="Retry scanning this receipt"
                >
                  <RotateCcw size={15} color={THEME.colors.primaryForeground} />
                  <Text
                    style={[
                      styles.sleekPrimaryBtnText,
                      { color: THEME.colors.primaryForeground },
                    ]}
                  >
                    Retry Scan
                  </Text>
                </TouchableOpacity>
              )}

              <TouchableOpacity
                style={styles.sleekSecondaryBtn}
                onPress={handleResetToPicker}
                activeOpacity={0.75}
                accessibilityRole="button"
                accessibilityLabel="Pick another receipt photo"
              >
                <ImageIcon size={15} color={THEME.colors.text} />
                <Text style={styles.sleekSecondaryBtnText}>Pick Another Photo</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.sleekTertiaryBtn}
                onPress={handleManualEntry}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel="Enter expense details manually"
              >
                <Text
                  style={[
                    styles.sleekTertiaryBtnText,
                    { color: currentAccent.primary },
                  ]}
                >
                  Enter Manually Instead
                </Text>
                <ArrowRight size={14} color={currentAccent.primary} />
              </TouchableOpacity>
            </View>
          </Animated.View>
        )}

        {/* STEP 4: VERIFIED PARSED REVIEW POPUP */}
        {step === 'REVIEW' && scanResult && (
          <Animated.View entering={FadeInUp.duration(240)} style={styles.contentWrap}>
            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.reviewScrollContent}
            >
              {/* Merchant & Date Node */}
              <View style={styles.reviewTopRow}>
                {capturedImageUri && (
                  <Image
                    source={{ uri: capturedImageUri }}
                    style={styles.reviewThumb}
                    resizeMode="cover"
                  />
                )}
                <View style={styles.reviewTopInfo}>
                  <Text style={styles.fieldLabel}>MERCHANT / TITLE</Text>
                  <View style={styles.merchantInputRow}>
                    <TextInput
                      style={styles.merchantTextInput}
                      value={merchantInput}
                      onChangeText={setMerchantInput}
                      placeholder="Merchant Name"
                      placeholderTextColor={THEME.colors.textMuted}
                      maxLength={50}
                      returnKeyType="next"
                      onSubmitEditing={() => amountInputRef.current?.focus()}
                    />
                    <Pencil size={12} color={THEME.colors.textMuted} />
                  </View>
                  <View style={styles.dateRow}>
                    <Calendar size={11} color={THEME.colors.textMuted} />
                    <Text style={styles.dateText}>
                      {scanResult.date || 'Today'}
                    </Text>
                  </View>
                </View>
              </View>

              <View style={styles.hairlineDivider} />

              {/* Amount Spotlight Node */}
              <View style={styles.amountSection}>
                <Text style={styles.fieldLabel}>DETECTED TOTAL</Text>
                <View style={styles.amountRow}>
                  <Text
                    style={[
                      styles.currencySymbol,
                      { color: currentAccent.primary },
                    ]}
                  >
                    {currencySymbol}
                  </Text>
                  <TextInput
                    ref={amountInputRef}
                    style={styles.amountInput}
                    value={amountInput}
                    onChangeText={(t) => setAmountInput(sanitizeCurrencyAmountInput(t))}
                    keyboardType="decimal-pad"
                    returnKeyType="done"
                    placeholder="0.00"
                    placeholderTextColor={THEME.colors.textMuted}
                  />
                </View>
              </View>

              <View style={styles.hairlineDivider} />

              {/* Category Pill */}
              <View style={styles.categoryWrap}>
                <View style={styles.categoryPill}>
                  <Tag size={12} color={currentAccent.primary} />
                  <Text
                    style={[
                      styles.categoryPillText,
                      { color: currentAccent.primary },
                    ]}
                  >
                    {scanResult.category.master} › {scanResult.category.sub}
                  </Text>
                </View>
              </View>

              {/* Action Buttons */}
              <View style={styles.reviewActionsStack}>
                <TouchableOpacity
                  style={[
                    styles.sleekPrimaryBtn,
                    { backgroundColor: currentAccent.primary },
                  ]}
                  onPress={handleUseInExpense}
                  activeOpacity={0.85}
                  accessibilityRole="button"
                  accessibilityLabel="Use scanned values in expense"
                >
                  <Text
                    style={[
                      styles.sleekPrimaryBtnText,
                      { color: THEME.colors.primaryForeground },
                    ]}
                  >
                    Use in Expense
                  </Text>
                  <ArrowRight size={16} color={THEME.colors.primaryForeground} />
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.scanAnotherBtn}
                  onPress={handleResetToPicker}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel="Scan another receipt photo"
                >
                  <RotateCcw size={13} color={THEME.colors.textMuted} />
                  <Text style={styles.scanAnotherBtnText}>Scan Another</Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </Animated.View>
        )}
      </BottomSheetModal>
    </View>
  );
}

const styles = StyleSheet.create({
  transparentRoot: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  contentWrap: {
    gap: 4,
    paddingTop: THEME.spacing.xs,
    paddingBottom: THEME.spacing.md,
  },
  hairlineDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: THEME.colors.hairline,
    marginVertical: THEME.spacing.sm,
  },

  /* ── Verified Header Badge ── */
  verifiedHeaderBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: THEME.radius.full,
    backgroundColor: THEME.colors.successMuted,
    borderWidth: 1,
    borderColor: THEME.colors.successBorder,
  },
  verifiedHeaderText: {
    fontSize: 10,
    fontWeight: THEME.typography.weight.bold,
    color: THEME.colors.success,
    letterSpacing: 0.5,
  },

  /* ── Editorial Option Rows (No-Div) ── */
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: THEME.spacing.md,
    gap: THEME.spacing.md,
  },
  optionIconNode: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: THEME.colors.surfaceElevated,
    borderWidth: 1,
    borderColor: THEME.colors.border,
  },
  optionTextCol: {
    flex: 1,
    gap: 2,
  },
  optionTitle: {
    fontSize: THEME.typography.size.subtitle,
    fontWeight: THEME.typography.weight.semibold,
    color: THEME.colors.text,
  },
  optionSubtitle: {
    fontSize: THEME.typography.size.caption,
    fontWeight: THEME.typography.weight.normal,
    color: THEME.colors.textMuted,
  },
  minimalFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingTop: THEME.spacing.sm,
    paddingBottom: THEME.spacing.xs,
  },
  minimalFooterText: {
    fontSize: 11,
    fontWeight: THEME.typography.weight.normal,
    color: THEME.colors.textMuted,
  },

  /* ── Processing State ── */
  processingWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: THEME.spacing.xl,
    gap: THEME.spacing.sm,
  },
  processingThumb: {
    width: 76,
    height: 76,
    borderRadius: THEME.radius.md,
    borderWidth: 1,
    borderColor: THEME.colors.border,
    marginBottom: THEME.spacing.sm,
  },
  processingSpinner: {
    marginVertical: THEME.spacing.xs,
  },
  processingTitle: {
    fontSize: THEME.typography.size.subtitle,
    fontWeight: THEME.typography.weight.bold,
    color: THEME.colors.text,
    textAlign: 'center',
  },
  processingSub: {
    fontSize: THEME.typography.size.caption,
    fontWeight: THEME.typography.weight.normal,
    color: THEME.colors.textMuted,
    textAlign: 'center',
  },
  cancelProcessingBtn: {
    paddingVertical: THEME.spacing.sm,
    paddingHorizontal: THEME.spacing.lg,
    marginTop: THEME.spacing.md,
  },
  cancelProcessingText: {
    fontSize: THEME.typography.size.body,
    fontWeight: THEME.typography.weight.medium,
    color: THEME.colors.textMuted,
  },

  /* ── Error Popup Node & Buttons ── */
  errorHero: {
    alignItems: 'center',
    paddingVertical: THEME.spacing.md,
    gap: THEME.spacing.md,
  },
  errorIconCircle: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: THEME.colors.dangerMuted,
    borderWidth: 1,
    borderColor: THEME.colors.danger,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorMessageText: {
    fontSize: THEME.typography.size.body,
    fontWeight: THEME.typography.weight.normal,
    color: THEME.colors.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
    paddingHorizontal: THEME.spacing.md,
  },
  errorButtonsStack: {
    gap: THEME.spacing.sm,
    paddingTop: THEME.spacing.xs,
  },

  /* ── Sleek Shared Buttons ── */
  sleekPrimaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    borderRadius: THEME.radius.md,
  },
  sleekPrimaryBtnText: {
    fontSize: THEME.typography.size.body,
    fontWeight: THEME.typography.weight.semibold,
  },
  sleekSecondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: THEME.radius.md,
    backgroundColor: THEME.colors.surfaceElevated,
    borderWidth: 1,
    borderColor: THEME.colors.border,
  },
  sleekSecondaryBtnText: {
    fontSize: THEME.typography.size.body,
    fontWeight: THEME.typography.weight.medium,
    color: THEME.colors.text,
  },
  sleekTertiaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: THEME.spacing.sm,
  },
  sleekTertiaryBtnText: {
    fontSize: THEME.typography.size.body,
    fontWeight: THEME.typography.weight.medium,
  },

  /* ── Review Popup Content ── */
  reviewScrollContent: {
    gap: 6,
    paddingBottom: THEME.spacing.sm,
  },
  reviewTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: THEME.spacing.md,
    paddingVertical: THEME.spacing.xs,
  },
  reviewThumb: {
    width: 60,
    height: 60,
    borderRadius: THEME.radius.sm,
    borderWidth: 1,
    borderColor: THEME.colors.border,
  },
  reviewTopInfo: {
    flex: 1,
    gap: 3,
  },
  fieldLabel: {
    fontSize: 10,
    fontWeight: THEME.typography.weight.bold,
    color: THEME.colors.textMuted,
    letterSpacing: 0.6,
  },
  merchantInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  merchantTextInput: {
    flex: 1,
    fontSize: THEME.typography.size.subtitle,
    fontWeight: THEME.typography.weight.semibold,
    color: THEME.colors.text,
    padding: 0,
  },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  dateText: {
    fontSize: 11,
    color: THEME.colors.textMuted,
  },
  amountSection: {
    paddingVertical: THEME.spacing.xs,
    gap: 2,
  },
  amountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  currencySymbol: {
    fontSize: 26,
    fontWeight: THEME.typography.weight.bold,
  },
  amountInput: {
    flex: 1,
    fontSize: 28,
    fontWeight: THEME.typography.weight.bold,
    color: THEME.colors.text,
    padding: 0,
  },
  categoryWrap: {
    flexDirection: 'row',
    paddingVertical: THEME.spacing.xs,
  },
  categoryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: THEME.radius.full,
    backgroundColor: THEME.colors.surfaceElevated,
    borderWidth: 1,
    borderColor: THEME.colors.border,
  },
  categoryPillText: {
    fontSize: 11,
    fontWeight: THEME.typography.weight.medium,
  },
  reviewActionsStack: {
    gap: THEME.spacing.sm,
    paddingTop: THEME.spacing.md,
  },
  scanAnotherBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: THEME.spacing.sm,
  },
  scanAnotherBtnText: {
    fontSize: THEME.typography.size.caption,
    fontWeight: THEME.typography.weight.medium,
    color: THEME.colors.textMuted,
  },
});
