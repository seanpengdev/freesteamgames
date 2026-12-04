export const GUIDES = [
  {
    slug: 'claim-free-steam-games',
    title: 'How to claim a free-to-keep game on Steam',
    description: 'Find the right Steam giveaway, add the included edition to your account, and check the license before the promotion ends.',
    intro: 'You can claim a Steam giveaway from a browser, even on a computer where you never plan to install the game. Before the deadline, you need to add the offered game to the Steam account you use for your library.',
    store: 'steam',
    sections: [
      {
        id: 'find-the-giveaway',
        title: 'Read the offer on the Steam store page',
        paragraphs: [
          'Follow the official Steam link and look for wording that says you can keep the game if you get it before the stated time. A single page can advertise a free weekend, a discounted deluxe edition and paid bundles. Read the offer beside the button you intend to use.',
          'Check the name of the item. A Steam giveaway can also cover downloadable content (DLC). If the item requires a base game you do not own, claiming the add-on alone will not give you the full game.',
        ],
      },
      {
        id: 'add-to-account',
        title: 'Add the included edition to your account',
        steps: [
          'Sign in and check the account name, especially if other people use Steam on the same device.',
          'Find the giveaway for the named edition and confirm it shows a zero price or a 100% discount. Select Add to Account when Steam offers that action.',
          'Wait for Steam to confirm that the game was added. You can close an installation prompt and download the game another day.',
        ],
      },
      {
        id: 'verify-the-license',
        title: 'Check that you received the license',
        paragraphs: [
          'Search for the title in your Steam Library. For another account-level check, open Account details and choose View licenses and product key activations. This is especially helpful if you had already installed the game during an earlier free weekend.',
        ],
      },
      {
        id: 'price-still-showing',
        title: 'If Steam still shows a price',
        paragraphs: [
          'Check the edition, deadline and offer wording again before approving a purchase. A weekend trial can end while a sale for the same game continues. If the giveaway has closed and you never added the license, an old download or an item on your wishlist will not complete the claim.',
        ],
      },
    ],
    sources: [
      { title: 'Steamworks guide to free-to-keep promotions', url: 'https://partner.steamgames.com/doc/marketing/discounts/freetokeep' },
      { title: 'Steamworks guide to free weekends', url: 'https://partner.steamgames.com/doc/marketing/discounts/freeweekends' },
      { title: 'Steam account licenses and product key activations', url: 'https://store.steampowered.com/account/licenses/' },
    ],
  },
  {
    slug: 'claim-free-epic-games',
    title: 'How to claim a free game on the Epic Games Store',
    description: 'Choose the current PC giveaway on Epic, confirm the free order, and find the game in the library of the account that claimed it.',
    intro: 'Epic publishes current and upcoming offers on its Free Games page. You can claim a PC giveaway in a web browser and install it through the Epic Games Launcher later. The offer must still be open when Epic grants it to your account.',
    store: 'epic',
    sections: [
      {
        id: 'choose-the-current-offer',
        title: 'Choose a PC game available now',
        paragraphs: [
          'Look at the platform and the dates printed on the game card. Epic also features mobile offers and games that are always free to play. An upcoming title may already have a store page while its giveaway is still days away.',
          'Open the card and read what is included. A pack of currency or costumes for an existing game is a different offer from the full PC game, even when the artwork and the character names look familiar.',
        ],
      },
      {
        id: 'complete-the-claim',
        title: 'Complete the free order',
        steps: [
          'Sign in to the Epic account you want to use in the launcher. Check the display name if you have several ways to sign in.',
          'Choose Get for the included edition. Epic’s weekly giveaway instructions call for two-factor authentication, so have your sign-in method ready. If an order summary opens, check that the total is zero before placing the order.',
          'Wait for confirmation or an indication that the title is in your library. Adding it to a wishlist only saves the listing for later.',
        ],
      },
      {
        id: 'find-your-game',
        title: 'Find the game after claiming',
        paragraphs: [
          'Open Library in the Epic Games Launcher under the same account and search for the title. Clear any filter that shows only installed games. A receipt from Epic for the free order can help you identify which account claimed it. You can leave the download until you have room.',
        ],
      },
      {
        id: 'check-a-paid-listing',
        title: 'If the listing asks you to pay',
        paragraphs: [
          'Reopen the current giveaway from the Free Games page and compare its dates and edition with the listing. If the window has ended, Epic does not grant missed weekly claims. If you already have a receipt for this title, check that account’s library before considering a purchase.',
        ],
      },
    ],
    sources: [
      { title: 'Epic Games Store free games', url: 'https://store.epicgames.com/en-US/free-games' },
      { title: 'Epic Games Support on weekly free game claims', url: 'https://www.epicgames.com/help/c-41804731/c-Trending_0/can-i-get-more-information-about-the-weekly-free-game-on-the-epic-games-store-a21954037' },
      { title: 'Epic Games Support on free game receipts', url: 'https://www.epicgames.com/help/c-41804731/c-32596660/a14263843' },
    ],
  },
  {
    slug: 'claim-free-gog-games',
    title: 'How to claim a free GOG giveaway',
    description: 'Find GOG’s giveaway banner, check which game it grants, then confirm the title in your library and choose how to download it.',
    intro: 'For some GOG giveaways the place to claim is a banner on the storefront. The game’s own product page may still show its regular purchase options. Follow the giveaway link and check the featured title before you add anything to a cart.',
    store: 'gog',
    sections: [
      {
        id: 'open-the-giveaway',
        title: 'Find the banner for the named game',
        paragraphs: [
          'Open the official GOG giveaway link. If the product page has a Go to giveaway action, follow it to the promotion. Compare the title and edition on the banner with the game you came for. A link from an older article can lead to a storefront featuring a different giveaway today.',
        ],
      },
      {
        id: 'claim-on-gog',
        title: 'Claim it on your GOG account',
        steps: [
          'Sign in to the GOG account where you want to keep the game. Return to the giveaway if signing in took you away from the promotion.',
          'Read the banner and any terms next to its claim button. If it mentions promotional emails or other consent, read what this particular offer asks you to accept before proceeding.',
          'Use the giveaway action while it is active and wait for confirmation. If you reach a checkout that shows a charge, stop there and check the banner again.',
        ],
      },
      {
        id: 'open-your-library',
        title: 'Verify your copy and download it later',
        paragraphs: [
          'Open the Games section of your GOG account in the browser and search for the exact title. You can come back to this library after the promotion. GOG GALAXY is optional. To install without the client, select the game in your web library and look for its offline backup installers.',
        ],
      },
      {
        id: 'missing-giveaway',
        title: 'If the banner is gone',
        paragraphs: [
          'Check your library first if you remember claiming. If you have no copy and the advertised giveaway has ended, the regular product listing may be the only offer left. A priced cart will purchase the title at the amount shown. Wait for another promotion if you want a free copy.',
        ],
      },
    ],
    sources: [
      { title: 'GOG storefront giveaway section', url: 'https://www.gog.com/en/#giveaway' },
      { title: 'Your GOG games library', url: 'https://www.gog.com/account' },
      { title: 'GOG Support on downloads and offline installers', url: 'https://support.gog.com/hc/en-us/articles/213148105-How-do-I-download-my-purchased-items?product=gog' },
    ],
  },
  {
    slug: 'free-to-keep-vs-free-to-play',
    title: 'Free to keep, free to play, or a free weekend?',
    description: 'Read a PC game offer and work out what happens after the deadline, which edition you receive, and whether you need to claim it now.',
    intro: 'A zero price tells you what it costs to start. To decide whether to claim a game today, check what the deadline applies to and what the store will let your account do once that deadline passes.',
    store: null,
    sections: [
      {
        id: 'read-the-offer',
        title: 'What does the deadline mean?',
        bullets: [
          'Free to keep. The deadline is the last chance to add the offered license for free. Once the claim succeeds, the game stays in your account after the giveaway ends. You can install it later.',
          'Free to play. The base game is offered at no upfront price as its normal business model. There is generally no weekly claim deadline for the base game. Optional purchases such as expansions or cosmetics can have their own prices.',
          'Free weekend or trial. The deadline can mark the end of play access. A trial can let you download and play the full game for a few days. Playing during that window does not grant the paid game afterward.',
        ],
      },
      {
        id: 'identify-the-item',
        title: 'Read the item name as carefully as the date',
        paragraphs: [
          'A giveaway can cover a single expansion, a starter pack or a particular edition. Look for a base-game requirement on the product page. For example, a free expansion for a paid game gives you the expansion license. You still need access to the underlying game to use it.',
        ],
      },
      {
        id: 'read-two-dates',
        title: 'When one page lists two dates',
        paragraphs: [
          'Suppose a store offers free play through Sunday and a 70% sale through Tuesday. Sunday is when trial access ends. Tuesday is the last day of the discounted purchase price. If the offer instead invites you to add the game by Sunday and keep it afterward, Sunday is your deadline to claim.',
        ],
      },
      {
        id: 'confirm-the-result',
        title: 'Before the offer closes',
        paragraphs: [
          'To claim a free-to-keep game, sign in to the named store, confirm that the offered item is free, and complete the claim. Check the title in that account’s library or license history. A download on your computer can be left over from a trial. If the store now shows a price, check your account and the original terms before paying.',
        ],
      },
    ],
    sources: [
      { title: 'Steamworks guide to free-to-keep promotions', url: 'https://partner.steamgames.com/doc/marketing/discounts/freetokeep' },
      { title: 'Steamworks guide to free weekends', url: 'https://partner.steamgames.com/doc/marketing/discounts/freeweekends' },
      { title: 'Steamworks guide to free-to-play games', url: 'https://partner.steamgames.com/doc/store/freetoplay' },
    ],
  },
];
