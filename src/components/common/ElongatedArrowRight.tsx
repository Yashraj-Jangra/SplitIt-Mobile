import React from 'react';
import { StyleProp, ViewStyle } from 'react-native';
import Svg, { Line, Polyline } from 'react-native-svg';
import { THEME } from '../../constants/theme';

export interface ElongatedArrowRightProps {
  /**
   * Total width of the elongated arrow (default: 38).
   * Noticeably wider than standard 1:1 square icon (e.g. 22x22), giving a sleek `-->` appearance.
   */
  width?: number;
  /**
   * Height of the arrow (default: 18). Kept compact so only width is increased.
   */
  height?: number;
  /**
   * Stroke color of the arrow (defaults to THEME.colors.primary or active accent).
   */
  color?: string;
  /**
   * Stroke width of the arrow line and head (default: 2.4).
   */
  strokeWidth?: number;
  /**
   * Optional custom style applied to the Svg container.
   */
  style?: StyleProp<ViewStyle>;
}

/**
 * Sleek, elongated horizontal transfer arrow (`-->`).
 * Provides an elongated stem with a crisp 45° arrowhead without increasing vertical height.
 */
export const ElongatedArrowRight: React.FC<ElongatedArrowRightProps> = ({
  width = 38,
  height = 18,
  color = THEME.colors.primary,
  strokeWidth = 2.4,
  style,
}) => {
  const centerY = height / 2;
  const headSize = 6;
  const startX = strokeWidth;
  const endX = width - strokeWidth;
  const headStartX = endX - headSize;

  return (
    <Svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      fill="none"
      style={style}
    >
      <Line
        x1={startX}
        y1={centerY}
        x2={endX}
        y2={centerY}
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Polyline
        points={`${headStartX} ${centerY - headSize} ${endX} ${centerY} ${headStartX} ${centerY + headSize}`}
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
};
