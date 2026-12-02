import { Composition } from "remotion";
import { PopupShort } from "./popup/Short";
import { FPS, TOTAL } from "./popup/edl";

export const RemotionRoot: React.FC = () => (
  <Composition id="popup-workday" component={PopupShort} durationInFrames={TOTAL} fps={FPS} width={1080} height={1920} />
);
