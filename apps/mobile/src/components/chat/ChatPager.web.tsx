import {
  Children,
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import {
  ScrollView,
  View,
  useWindowDimensions,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { clampPagerIndex, pagerIndexFromScrollOffset } from "./chat-pager-model";

export type ChatPagerHandle = { setPage: (page: number) => void };
type Props = {
  initialPage?: number;
  onPageSelected?: (event: { nativeEvent: { position: number } }) => void;
  children?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
};

// Browser debug uses the shared panes and retains their mounted state;
// native targets continue to use react-native-pager-view unchanged.
export default forwardRef<ChatPagerHandle, Props>(function ChatPager(
  { initialPage = 0, onPageSelected, children, style },
  ref,
) {
  const pages = Children.toArray(children);
  const viewport = useWindowDimensions();
  const [width, setWidth] = useState(viewport.width);
  const selected = useRef(clampPagerIndex(initialPage, pages.length));
  const scroll = useRef<ScrollView>(null);
  const select = useCallback(
    (value: number) => {
      const next = clampPagerIndex(value, pages.length);
      if (selected.current !== next) {
        selected.current = next;
        onPageSelected?.({ nativeEvent: { position: next } });
      }
      return next;
    },
    [onPageSelected, pages.length],
  );
  useImperativeHandle(
    ref,
    () => ({
      setPage(page) {
        const next = select(page);
        scroll.current?.scrollTo({ x: width * next, animated: false });
      },
    }),
    [select, width],
  );
  useEffect(() => {
    scroll.current?.scrollTo({ x: width * selected.current, animated: false });
  }, [width]);
  return (
    <ScrollView
      ref={scroll}
      style={style}
      horizontal
      pagingEnabled
      showsHorizontalScrollIndicator={false}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      onScroll={(event) =>
        select(pagerIndexFromScrollOffset(event.nativeEvent.contentOffset.x, width, pages.length))
      }
      scrollEventThrottle={16}
    >
      {pages.map((page, index) => (
        <View key={index} style={{ width, flexShrink: 0, height: "100%" }}>
          {page}
        </View>
      ))}
    </ScrollView>
  );
});
