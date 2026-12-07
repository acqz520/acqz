/**
 * Everyday tools listed on /tools/. To add one, append an entry here;
 * the menu has a single "Tools" item, so it never grows with the list.
 */
export type Tool = {
  title: string;
  /** shown next to the title, e.g. the English name */
  subtitle?: string;
  url: string;
  description: string;
  tags: string[];
  /** a short practical note, e.g. what is needed to sync */
  note?: string;
};

export const tools: Tool[] = [
  {
    title: "背单词",
    subtitle: "Vocab",
    url: "/vocab/",
    description:
      "高频 8000 词按记忆曲线复习：每个词带音标、全部义项和中英例句，可以朗读跟读。默认是终端界面，按 T 切换成卡片界面。",
    tags: ["英语", "间隔复习", "手机可用"],
    note: "不填口令也能用，进度只存在当前浏览器；在设置里填入同步口令后，手机和电脑共用一份进度。",
  },
];
