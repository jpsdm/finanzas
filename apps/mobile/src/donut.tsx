import Svg, { Circle } from 'react-native-svg';

export function Donut({ data, size = 190 }: { data: { id: number; color: string; cents: number }[]; size?: number }) {
  const stroke = size * 0.25;
  const radius = (size - stroke) / 2;
  const around = 2 * Math.PI * radius;
  const total = data.reduce((sum, d) => sum + d.cents, 0);
  let start = 0;
  return (
    <Svg width={size} height={size} style={{ alignSelf: 'center', transform: [{ rotate: '-90deg' }] }}>
      {data.map((d) => {
        const length = (d.cents / total) * around;
        const offset = start;
        start += length;
        return (
          <Circle key={d.id} cx={size / 2} cy={size / 2} r={radius} stroke={d.color} strokeWidth={stroke} fill="none" strokeDasharray={[length, around - length]} strokeDashoffset={-offset} />
        );
      })}
    </Svg>
  );
}
