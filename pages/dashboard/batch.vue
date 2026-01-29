<template>
  <div class="h-full flex flex-col p-4 gap-4 overflow-hidden">
    <div class="flex flex-col gap-2">
      <h1 class="text-2xl font-bold">批量下载公众号文章</h1>
      <p class="text-gray-500 text-sm">输入公众号名称，自动批量搜索并下载文章到服务器。</p>
    </div>

    <div class="flex gap-4 h-full overflow-hidden">
      <!-- Left Panel: Configuration -->
      <div class="w-1/3 flex flex-col gap-4 bg-white dark:bg-slate-900 p-4 rounded-lg shadow h-full overflow-y-auto">
        <div class="flex flex-col gap-2">
          <label class="font-medium">目标公众号 (一行一个)</label>
          <UTextarea
            v-model="accounts"
            :rows="10"
            placeholder="例如：&#10;央视新闻&#10;新华社"
            class="w-full"
          />
        </div>

        <div class="flex flex-col gap-2">
          <label class="font-medium">下载范围</label>
          <URadioGroup
            v-model="scope"
            :options="[
              { label: '最近 10 篇', value: 'recent' },
              { label: '全部文章 (慎用)', value: 'all' }
            ]"
          />
        </div>

        <div class="pt-4">
          <UButton
            block
            color="primary"
            size="lg"
            :loading="loading"
            @click="startBatch"
          >
            开始批量下载
          </UButton>
        </div>
      </div>

      <!-- Right Panel: Logs -->
      <div class="w-2/3 bg-black text-green-400 p-4 rounded-lg shadow font-mono text-sm overflow-y-auto flex flex-col">
        <div class="flex justify-between items-center mb-2 border-b border-gray-700 pb-2">
          <span class="font-bold">运行日志</span>
          <UButton
            size="xs"
            color="gray"
            variant="ghost"
            icon="i-lucide:rotate-cw"
            @click="fetchLogs"
          >
            刷新
          </UButton>
        </div>
        <div ref="logContainer" class="flex-1 overflow-auto whitespace-pre-wrap">
          <div v-if="logs.length === 0" class="text-gray-500 italic">暂无日志...</div>
          <div v-for="(log, index) in logs" :key="index" class="mb-1">
            <span class="text-gray-500">[{{ log.time }}]</span> {{ log.message }}
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
const accounts = ref('');
const scope = ref('recent');
const loading = ref(false);
const logs = ref<{ time: string; message: string }[]>([]);
const logTimer = ref<any>(null);
const logContainer = ref<HTMLElement | null>(null);

onMounted(() => {
  fetchLogs();
  logTimer.value = setInterval(fetchLogs, 2000);
});

onUnmounted(() => {
  if (logTimer.value) clearInterval(logTimer.value);
});

async function startBatch() {
  const accountList = accounts.value.split('\n').map(s => s.trim()).filter(Boolean);
  if (accountList.length === 0) {
    alert('请至少输入一个公众号名称');
    return;
  }

  loading.value = true;
  try {
    await $fetch('/api/web/batch/submit', {
      method: 'POST',
      body: {
        accounts: accountList,
        scope: scope.value
      }
    });
    // Clear logs locally? No, let server decide.
    fetchLogs();
  } catch (e: any) {
    console.error(e);
    alert('启动失败: ' + (e.message || '未知错误'));
  } finally {
    loading.value = false;
  }
}

async function fetchLogs() {
  try {
    const data = await $fetch<{ logs: { time: string; message: string }[] }>('/api/web/batch/logs');
    if (data && data.logs) {
      logs.value = data.logs;
    }
  } catch (e) {
    // ignore
  }
}

watch(logs, () => {
  if (logContainer.value) {
    nextTick(() => {
      logContainer.value.scrollTop = logContainer.value.scrollHeight;
    });
  }
}, { deep: true });
</script>
