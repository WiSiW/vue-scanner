# vue-scanner

基于 AST 的 Vue 文件分析引擎，支持依赖分析、影响范围分析、循环依赖检测与交互式可视化。

## 功能

- **扫描项目**：递归扫描 `.vue` 文件
- **解析 Vue 文件**：提取 `template`、`script`、`scriptSetup`
- **解析 Import**：提取模块依赖
- **解析组件引用**：分析 `template` 中使用的子组件
- **构建依赖图**：维护组件间的父子关系
- **路由分析**：解析 Vue Router 配置，建立路由与组件关联
- **输出报告**：生成 JSON 与交互式 HTML（支持缩放、搜索、高亮路径、双击查看源码）
- **分析工具**：
  - 查找组件被谁引用
  - 删除影响分析
  - 循环依赖检测
  - 未使用组件检测
  - 组件层级统计

## 安装

```bash
npm install
npm run build
```

## 使用

### 扫描项目并生成报告

```bash
npm run dev scan -- --root ./your-vue-project
```

或构建后：

```bash
node dist/index.js scan --root ./your-vue-project --out ./output
```

### 删除影响分析

```bash
node dist/index.js impact --root ./your-vue-project --file ./your-vue-project/src/components/UserForm.vue
```

### 查找组件引用

```bash
node dist/index.js refs --root ./your-vue-project --file ./your-vue-project/src/components/UserTable.vue
```

## 输出

- `output/graph.json`：依赖图 JSON
- `output/report.html`：交互式可视化报告

## 技术栈

- TypeScript
- @vue/compiler-sfc / @vue/compiler-dom
- @babel/parser / @babel/traverse
- vis-network（HTML 可视化）
