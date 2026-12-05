# 接入 Pokéco

[English](../../docs/integration.md) | 中文 · [自定义地图](customization.md) · [API 参考](api.md)

| 使用场景 | 入口 |
| --- | --- |
| 在博客、CMS 或静态页面展示互动地图 | [嵌入 iframe](#嵌入-iframe) |
| 在自己的应用中使用地图、界面状态和覆盖层 | [挂载 Web SDK](#挂载-web-sdk) |
| 从服务、Worker 或脚本搜索地点 | [使用无界面客户端](#使用无界面客户端) |
| 在 WebAssembly 宿主中做投影或网格吸附 | [使用独立 Wasm 几何模块](#使用独立-wasm-几何模块) |

## 嵌入 iframe

将下面的 HTML 粘贴到页面即可加载 GitHub Pages 上的地图和内置控件。

```html
<iframe
  src="https://garfieldzhu.github.io/Pokeco/#map"
  title="Pokéco world atlas"
  loading="lazy"
  style="width: 100%; height: 640px; border: 0"
></iframe>
```

如果宿主需要控制视图或接收选择事件，可以使用[可控 iframe 消息桥](customization.md#在宿主中控制-iframe)。部署清单需要声明 `iframe.v1` 能力。

## 挂载 Web SDK

按[项目运行说明](../README.md#本地运行)做好准备后，执行 `pnpm run build`，通过 HTTP(S) 提供完整的 `dist/`。可打开[线上接入示例](https://garfieldzhu.github.io/Pokeco/atlas-example.html)，或访问自己部署的 `atlas-example.html`。

将下面的代码另存为 `integration.html`，放在部署的 `api/` 和 `assets/` 同级，或把清单 URL 改为自己的 Pokéco 部署地址。清单是稳定入口，解析出的模块 URL 属于某一发布版。

```html
<div id="atlas" style="--pokeco-map-height: 460px"></div>
<p id="status" role="status">Loading Pokéco…</p>

<script type="module">
  const container = document.querySelector('#atlas');
  const status = document.querySelector('#status');

  try {
    const manifestUrl = new URL('./api/v1/manifest.json', document.baseURI);
    const response = await fetch(manifestUrl);
    if (!response.ok) throw new Error(`Pokéco discovery returned HTTP ${response.status}`);

    const manifest = await response.json();
    const assetBase = new URL(manifest.assetBase, manifestUrl);
    const { createAtlasClient, mountAtlas } =
      await import(new URL(manifest.entry, assetBase).href);
    const client = await createAtlasClient({ manifestUrl, manifest });

    try {
      const map = await mountAtlas(container, {
        client,
        initialView: { kind: 'region', sheetId: 'emerald' },
        locale: 'en',
      });

      status.textContent = 'Hoenn atlas ready.';
      const off = map.on('selectionchange', ({ payload }) => {
        status.textContent = payload.selection?.id ?? 'No selection';
      });
      window.addEventListener('pagehide', (event) => {
        if (!event.persisted) {
          off();
          map.destroy();
          client.dispose();
        }
      });
    } catch (error) {
      client.dispose();
      throw error;
    }
  } catch (error) {
    status.textContent = error instanceof Error ? error.message : 'Could not open Pokéco.';
  }
</script>
```

在 React、Vue、Svelte 等客户端应用中，等地图容器挂载后再运行接入代码。把 `AbortSignal` 传给清单请求、客户端初始化及地图挂载，切换路由时即可取消仍在进行的操作。组件卸载时注销监听并调用 `map.destroy()`。共享客户端由最后一个使用方负责销毁。可以在容器上用 `--pokeco-map-height` 设置 Canvas 高度。

固定版本的 TypeScript 应用应保留该发布版的 `api.js`、整套 `types/` 及相对导入关系。清单的 `types` 指向公开声明。例如，将资源放在 `./vendor/pokeco/` 后，可用 `import type { AtlasController, Overlay } from './vendor/pokeco/types/api.js'`。类型导入解析到 `types/api.d.ts`，运行时代码仍由配套清单或固定的入口文件加载。


使用 `initialView: { kind: 'world' }` 挂载连续世界地图。若要打开独立地区图，请从 `client.listViews({ regionId: 'paldea' })` 返回的版本图中选择已发布的 `ViewRef`。局部详图也从同一接口发现。[当前视图表](api.md#当前地图视图)列出八张版本图和局部详图示例。

### 子路径与跨域部署

- 保留完整目录结构，包括固定的 `api/v1/manifest.json` 和带版本的 `assets/<release-id>/`。先相对清单 URL 解析 `assetBase`，再相对该目录解析各资源。若需要固定发布版，应同时保留清单和对应资源目录。
- 同源部署可直接使用。跨域加载 ESM 或数据时，资源服务器需要向宿主开放清单、JavaScript、JSON、Wasm 和按需数据的 CORS。JavaScript 使用对应媒体类型，Wasm 使用 `application/wasm` 以支持流式编译。页面与导入模块应来自可信源。普通 iframe 在自己的源上加载地图资源。[CORS](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS)
- 按带版本的 URL 缓存发布资源，让客户端重新验证固定清单。旧发布版资源下线后，读取新清单并一起重建客户端和控制器。

## 使用无界面客户端

Node.js、Web Worker 或其他支持 Fetch 和 ES 模块的 JavaScript 运行时可复用同样的清单发现与 ESM 导入流程。没有文档对象时提供完整的 HTTP(S) 清单 URL，调用上面的 `createAtlasClient({ manifestUrl, manifest })`，然后直接查询目录。

```js
const view = { kind: 'region', sheetId: 'emerald' };
const { items, nextCursor } = await client.search({ text: 'Route 110', view, limit: 10 });
console.log(items.map(({ ref, names, placements }) => ({ id: ref.id, name: names.en, placements })));

if (nextCursor) {
  const next = await client.search({ text: 'Route 110', view, limit: 10, cursor: nextCursor });
  console.log(next.items);
}
```

用 `listViews()` 发现可用地图，`getView()` 查看边界和转场，`getFeature()` 查询已知要素。需要时传入 `AbortSignal`，使用完毕后销毁客户端。返回结构见[数据 API](api.md#数据客户端与坐标p1)。

## 使用独立 Wasm 几何模块

Wasm ABI 提供数值投影与网格吸附。地图界面、目录查询、覆盖层和事件由 Web SDK 提供。

### JavaScript 宿主

解析 `assetBase` 后，可使用 SDK 加载器或直接实例化同一模块。SDK 支持 `loadGeometry({ wasmUrl })` 和 `loadGeometry({ wasmBytes })`。服务器端也可从文件读取字节再加载。

```js
const { loadGeometry } = await import(new URL(manifest.entry, assetBase).href);
const geometry = await loadGeometry({ wasmUrl: new URL(manifest.wasm, assetBase) });
console.log(geometry.project_axis(10, 100, 0.42)); // 52
console.log(geometry.snapped(-0.5, 1)); // -1
```

直接使用 Wasm 时，按同一份清单的 `wasm` 字段确定模块 URL。

```js
const response = await fetch(new URL(manifest.wasm, assetBase));
if (!response.ok) throw new Error(`Wasm download returned HTTP ${response.status}`);

const { instance } = await WebAssembly.instantiate(await response.arrayBuffer());
const { pokeco_abi_version, project_axis, snapped } = instance.exports;
if (typeof pokeco_abi_version !== 'function' || pokeco_abi_version() !== 1 ||
    typeof project_axis !== 'function' || typeof snapped !== 'function') {
  throw new Error('Pokéco geometry ABI 1 is required');
}

console.log(project_axis(10, 100, 0.42)); // 52
console.log(snapped(-0.5, 1)); // -1
```

### 原生 Wasm 宿主

可复制清单 `wasm` 字段指向的产物，或用 Cargo 构建模块。

```bash
rustup target add wasm32-unknown-unknown
cargo build --locked -p pokeco-world --lib --profile atlas --target wasm32-unknown-unknown
```

宿主以空导入集合实例化核心 Wasm 模块 `target/wasm32-unknown-unknown/atlas/pokeco_world.wasm`。先调用 `pokeco_abi_version`，然后按 [ABI 签名](api.md#独立-wasm-几何p1)绑定数值函数。在 Wasmtime 可以用命令行直接调用导出函数。

```bash
wasmtime run --invoke pokeco_abi_version target/wasm32-unknown-unknown/atlas/pokeco_world.wasm
wasmtime run --invoke project_axis target/wasm32-unknown-unknown/atlas/pokeco_world.wasm 10 100 0.42
```

预期结果依次为 `1` 和 `52`。应用代码可按类型绑定导出函数。[Wasmtime CLI](https://docs.wasmtime.dev/cli-options.html#running-custom-module-exports)

## 故障排查

| 现象 | 检查项 |
| --- | --- |
| 清单或分块返回 404 | 核对部署根路径和解析后的版本目录。使用 URL 解析部署根路径时保留末尾斜杠。 |
| 模块导入被拦截 | 检查响应媒体类型、跨域 CORS 响应头和宿主页内容安全策略。 |
| 返回 `INCOMPATIBLE_VERSION` | 检查 API 主版本、编译数据模式及 Wasm ABI。所有资源应来自同一发布版。 |
| 搜索到地点，但聚焦返回 `NOT_MAPPED` | 查看要素的 `placements`，先打开对应的 `ViewRef`。 |
| 可控 iframe 连接失败 | 检查 `iframe.v1`、父子页面的精确源、页面嵌入策略，以及 iframe 的脚本和源是否可用。 |
