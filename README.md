<img src="web-ui/src/logo.svg" alt="Grocery Goose logo: a goose pushing a shopping cart" width="120">

# Grocery Goose

Manage your family's grocery list and compare prices at your local grocery stores.

## Getting Started

André and Luccas, I have created families for you. Grocery Goose works for American grocery stores, so I moved your families to towns in Colorado. Hope you like mountains and snow. Please join your family!

[Join André's Family](https://grocerygoose.stevenwexler.me/join/RBUMZCGNPZ)

[Join Luccas's Family](https://grocerygoose.stevenwexler.me/join/T2HRZ5KYUX)

*André, your family lives in Golden, CO. Your family shops at the [King Soopers on Golden Rd](https://maps.app.goo.gl/B94krKmertB4CX5MA) and [Safeway on Jackson St](https://maps.app.goo.gl/Uf5Noi53usCsFDDU6).*

*Luccas, your family lives in Conifer, CO. Your family shops at the [King Soopers on Conifer Rd](https://maps.app.goo.gl/t39tRJMGCSF6xPmD9) in Aspen Park and [Safeway on Main St](https://maps.app.goo.gl/t6mTzVzT1qa657zZA).*

## How do you use Grocery Goose?

The AI helps you manage a grocery list and compare prices at your local grocery stores. It has read and edit access to your grocery list, and it can search for prices at your local grocery stores. Ask it things like:

- "How much does 2% milk cost?"
- "Add eggs to my list."
- "Will I pay less at King Soopers or Safeway?"


Ask the chat to manage your grocery lists or check prices:

![The Prices tab: each item's price at Safeway and King Soopers, with a total for each store](docs/screenshots/prices.png)


Grocery Goose uses a browser to check prices at your stores:

![A price check: browsers at Safeway and King Soopers searching for 2% milk, each with its live view and steps](docs/screenshots/price-check.png)

*Note: There is an observability page that we will look at in our interview, so be aware that your messages will be visible.*

## Observability Page

Go to the [observability page](https://grocerygoose.stevenwexler.me/observability). You can see LLM costs, latency, tool calls, and messages.

![The observability page: a summary of replies, failures, cost and typical time, then each message with its household, steps, time and cost](docs/screenshots/observability.png)

## Server Architecture

The server is Node and Express in TypeScript (`server/src`). It keeps data in PostgreSQL (Cloud SQL), keeps attached files in Cloud Storage, and runs on Cloud Run.

### Modules

| Module | What it does |
|---|---|
| [`server/`](https://github.com/steaks/grocery-goose/tree/main/server/src/server) | Starts Express, sends errors back as readable messages, and turns away requests from other websites. |
| [`households/`](https://github.com/steaks/grocery-goose/tree/main/server/src/households) | Households, members, invite codes, favorite stores, and the cookie that remembers which member a browser belongs to. Checks store addresses with the US Census Bureau's geocoder. |
| [`groceryList/`](https://github.com/steaks/grocery-goose/tree/main/server/src/groceryList) | The household's shared grocery list and the latest price found for each item at each store. |
| [`chatEngine/`](https://github.com/steaks/grocery-goose/tree/main/server/src/chatEngine) | The chat loop that both chats share: saves messages, calls the AI, runs the tools it asks for (several browsers at once, up to 8), streams everything to the page live, handles Stop, and trims long chats to a token limit. |
| [`groceryListChat/`](https://github.com/steaks/grocery-goose/tree/main/server/src/groceryListChat) | The grocery list chat: its prompt and tools for reading and changing the list and saving prices. |
| [`householdChat/`](https://github.com/steaks/grocery-goose/tree/main/server/src/householdChat) | The store setup chat: its prompt and tools for choosing the household's favorite stores. |
| [`browsers/`](https://github.com/steaks/grocery-goose/tree/main/server/src/browsers) | Browser Use trips: starts each one, follows its steps, keeps a saved browser per household so websites remember the chosen store, and has ready-made search scripts for Safeway and King Soopers. |
| [`llm/`](https://github.com/steaks/grocery-goose/tree/main/server/src/llm) | Calls the AI through OpenRouter, and fills in the prompt templates. |
| [`files/`](https://github.com/steaks/grocery-goose/tree/main/server/src/files) | Photos and files attached to chat messages, stored in a private Cloud Storage bucket. |
| [`admin/`](https://github.com/steaks/grocery-goose/tree/main/server/src/admin) | The data for the observability page: every reply, each AI call with its tokens and cost, and each tool call. |
| [`db/`](https://github.com/steaks/grocery-goose/tree/main/server/src/db) | The shared database connection, and transactions. |
| [`util/`](https://github.com/steaks/grocery-goose/tree/main/server/src/util) | Small text helpers. |

### AI Vendors

| Vendor | What it's used for |
|---|---|
| [OpenRouter](https://openrouter.ai) | One API for many AI models. The model is one setting, `OPENROUTER_MODEL`. |
| [GLM 5.3 Flash](https://openrouter.ai/z-ai/glm-5.3-flash) | The model that runs both chats, through OpenRouter. |
| [Browser Use](https://browser-use.com) | Cloud browsers that visit store websites to select a store location and look up prices. Its own model, `bu-4.0`, decides what to click. It's set with `BROWSER_USE_MODEL`. |

### AI Prompts

Prompts are stored in markdown files next to the code that uses them, and compiled with [Mustache](https://mustache.github.io). A change to a file counts from the next message.

| Prompt | Used for |
|---|---|
| [`groceryListChat/prompts/system.md`](https://github.com/steaks/grocery-goose/blob/main/server/src/groceryListChat/prompts/system.md) | Instructions for the grocery list chat: what it's for, and when to act without asking. |
| [`groceryListChat/prompts/lookupRules.md`](https://github.com/steaks/grocery-goose/blob/main/server/src/groceryListChat/prompts/lookupRules.md) | Added to every price lookup, so the browser takes fewer steps. |
| [`householdChat/prompts/system.md`](https://github.com/steaks/grocery-goose/blob/main/server/src/householdChat/prompts/system.md) | Instructions for the store setup chat. |
| [`householdChat/prompts/storeSetupRules.md`](https://github.com/steaks/grocery-goose/blob/main/server/src/householdChat/prompts/storeSetupRules.md) | Added to every store setup trip: how to select a store location on a website. |
| [`chatEngine/prompts/browserRules.md`](https://github.com/steaks/grocery-goose/blob/main/server/src/chatEngine/prompts/browserRules.md) | Rules for using browsers, in both chats' instructions. For example, trips cost money, and a browser can't see the chat. |
| [`browsers/prompts/storeSearch.md`](https://github.com/steaks/grocery-goose/blob/main/server/src/browsers/prompts/storeSearch.md) | Added to a trip to Safeway or King Soopers: a script that searches for every item at once. |
| [`browsers/prompts/tabRule.md`](https://github.com/steaks/grocery-goose/blob/main/server/src/browsers/prompts/tabRule.md) | Added to every trip: use the browser's first tab. |

### AI Tools

Each tool is defined in its own file, and each chat lists the tools it can use in its `tools.ts` file.

| Tool | Chat | What it does |
|---|---|---|
| [`use_browser`](https://github.com/steaks/grocery-goose/blob/main/server/src/chatEngine/tools/useBrowser.ts) | Both | Sends a Browser Use cloud browser on a task, such as looking up prices. Several calls in one reply run at the same time in the grocery list chat, and one at a time in the store setup chat. |
| [`open_file`](https://github.com/steaks/grocery-goose/blob/main/server/src/chatEngine/tools/openFile.ts) | Both | Looks again at a file attached earlier in the chat. |
| [`read_grocery_list`](https://github.com/steaks/grocery-goose/blob/main/server/src/groceryListChat/tools/readGroceryList.ts) | Grocery list | Reads the list as it is now, with item ids and latest prices. Other people change the list, so the AI reads it before every list-related answer. |
| [`add_list_items`](https://github.com/steaks/grocery-goose/blob/main/server/src/groceryListChat/tools/addListItems.ts) | Grocery list | Adds items to the list. |
| [`change_list_items`](https://github.com/steaks/grocery-goose/blob/main/server/src/groceryListChat/tools/changeListItems.ts) | Grocery list | Changes items, or marks them as in the cart. |
| [`remove_list_items`](https://github.com/steaks/grocery-goose/blob/main/server/src/groceryListChat/tools/removeListItems.ts) | Grocery list | Removes items from the list. |
| [`save_prices`](https://github.com/steaks/grocery-goose/blob/main/server/src/groceryListChat/tools/savePrices.ts) | Grocery list | Saves what a browser found at one store, including what it couldn't find. |
| [`add_favorite_store`](https://github.com/steaks/grocery-goose/blob/main/server/src/householdChat/tools/addFavoriteStore.ts) | Store setup | Checks a store's address with the US Census Bureau, then saves it as a favorite. |
| [`remove_favorite_store`](https://github.com/steaks/grocery-goose/blob/main/server/src/householdChat/tools/removeFavoriteStore.ts) | Store setup | Removes a favorite store. |

### Data Tier

The data lives in a PostgreSQL database on Cloud SQL. The schema is in [`database/grocerygoose.sql`](https://github.com/steaks/grocery-goose/blob/main/database/grocerygoose.sql).

Data is also kept in three other places:

- **Cloud Storage:** the contents of attached photos and files, in a private bucket.
- **Browser Use:** one saved browser per household, which keeps the cookies that tell store websites which location was selected.
- **Server memory:** open chats, live updates to pages, and Stop. That's why the server runs as a single Cloud Run instance.
