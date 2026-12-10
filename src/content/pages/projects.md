---
title: "Projects"
description: "Things I've built."
---

这里放你的作品。每个项目一个二级标题，写清楚做了什么、用了什么、链接在哪。

## 个人网站

基于 AstroPaper 搭建的个人站点，部署在 Cloudflare Pages。

- **技术栈**：Astro、Tailwind CSS、Cloudflare Pages
- **链接**：[GitHub](https://github.com/acqz520/acqz)

## 好玩代码铺 · Code & Play

一间能把作品带走的代码展厅：圣诞树、开卡包、扭蛋机、烦恼纸团、字符雕塑、风中便利贴、全球订单大屏、环太平洋机甲、夜读书房等十四件浏览器小作品，都能在线试玩、下载源码包，源码开头写好了给 AI 看的改造说明，拿回去让 AI 改成自己的版本。

- **技术栈**：原生 HTML / CSS / JS、Canvas、WebGL（three.js）、Web Audio
- **链接**：[进入展厅](/playground/)

## 宿舍漫游

照手机 3D 扫描在 Blender 里用脚本重建了一间六人宿舍，再把 Cycles 路径追踪的光照烘焙进贴图，做成能在浏览器里第一人称走动的小场景：WASD / 鼠标，手机上用摇杆，床和桌子会挡路，还能推开阳台门走出去看看，右上角有小地图。

- **技术栈**：Blender Python（程序化建模 + Cycles 烘焙）、three.js
- **亮点**：一千多个物体分组合并后再烘焙，烘焙时间从 3 小时降到 3 分钟（低清）；网页里不做实时光照，直接贴烘焙好的图
- **链接**：[进去转一圈](/dorm-walk/)
