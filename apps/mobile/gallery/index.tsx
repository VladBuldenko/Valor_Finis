// Development-only entry: `npm run ui:gallery` in apps/mobile.
import { registerRootComponent } from "expo";

import { GalleryApp } from "./gallery-app.tsx";

registerRootComponent(GalleryApp);
