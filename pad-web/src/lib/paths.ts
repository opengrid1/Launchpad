import { LAB } from "./skin";

/**
 * Where each page lives. Launchlab keeps everything about launches under /launchpad: the list, the page that
 * makes one, and each token by its address; and a person under /profile. The other sites keep their own.
 */
export const PATHS = LAB
  ? {
      home: "/launchpad",
      launch: "/launchpad/create",
      me: "/profile",
      coin: (address: string) => `/launchpad/${address}`,
      coinPrefix: "/launchpad/0x",
      profile: (address: string) => `/profile/${address}`,
    }
  : {
      home: "/",
      launch: "/launch",
      me: "/portfolio",
      coin: (address: string) => `/coin/${address}`,
      coinPrefix: "/coin/",
      profile: (_address: string) => "/portfolio",
    };
