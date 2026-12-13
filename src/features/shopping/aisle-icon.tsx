import {
  Apple,
  Beef,
  Croissant,
  CupSoda,
  Flame,
  Heart,
  Milk,
  Package,
  ShoppingBag,
  Snowflake,
  Sparkles,
} from 'lucide-react-native';

export function AisleIcon({
  category,
  color,
  size = 14,
  strokeWidth = 2,
}: {
  category: string;
  color: string;
  size?: number;
  strokeWidth?: number;
}) {
  switch (category) {
    case 'Produce':
      return <Apple size={size} color={color} strokeWidth={strokeWidth} />;
    case 'Bakery':
      return <Croissant size={size} color={color} strokeWidth={strokeWidth} />;
    case 'Meat & Seafood':
      return <Beef size={size} color={color} strokeWidth={strokeWidth} />;
    case 'Dairy & Eggs':
      return <Milk size={size} color={color} strokeWidth={strokeWidth} />;
    case 'Frozen':
      return <Snowflake size={size} color={color} strokeWidth={strokeWidth} />;
    case 'Pantry':
      return <Package size={size} color={color} strokeWidth={strokeWidth} />;
    case 'Spices':
      return <Flame size={size} color={color} strokeWidth={strokeWidth} />;
    case 'Beverages':
      return <CupSoda size={size} color={color} strokeWidth={strokeWidth} />;
    case 'Household':
      return <Sparkles size={size} color={color} strokeWidth={strokeWidth} />;
    case 'Personal care':
      return <Heart size={size} color={color} strokeWidth={strokeWidth} />;
    default:
      return <ShoppingBag size={size} color={color} strokeWidth={strokeWidth} />;
  }
}

const SHORT_AISLE_LABELS: Record<string, string> = {
  'Meat & Seafood': 'Meat & Fish',
  'Dairy & Eggs': 'Dairy',
  'Personal care': 'Care',
};

export function getShortAisleLabel(category: string): string {
  return SHORT_AISLE_LABELS[category] ?? category;
}
