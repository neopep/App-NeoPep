using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

sealed partial class WhatsApp : Form {
    static readonly Encoding Utf8=new UTF8Encoding(false);
    readonly string vault;
    readonly string runtime;
    readonly ConnectProfile environment;
    readonly byte[] entropy;
    readonly string draftPath;
    readonly string sendAuditPath;
    readonly string diagnosticPath;
    string draftGroupId="";
    readonly TabControl tabs=new TabControl();
    readonly Label connection=new Label(),summary=new Label(),diagnostic=new Label();
    readonly PictureBox qr=new PictureBox();
    Button pair,disconnect;
    readonly ListView groups=new ListView();
    readonly TextBox search=new TextBox();
    readonly Label groupStatus=new Label(),accountStatus=new Label(),groupAccount=new Label();
    readonly Dictionary<string,string> groupLastErrors=new Dictionary<string,string>(StringComparer.Ordinal);
    string accountLabel="WhatsApp";
    internal string GroupAccountLabel {get{return ready?accountLabel:"WhatsApp";}}
    static string GroupMode(string value){return value=="pn"?"PN":value=="lid"?"LID":"—";}
    static string GroupRole(string value){return value=="superadmin"?"Criador / admin":value=="admin"?"Administrador":value=="member"?"Membro":"—";}
    static string GroupPermission(string value){return value=="admins"?"Só admins":value=="all"?"Todos":"—";}
    readonly List<Dictionary<string,object>> groupRows=new List<Dictionary<string,object>>();
    readonly HashSet<string> selected=new HashSet<string>(StringComparer.Ordinal);
    bool drawingGroups,syncing;
    readonly Func<Guid,long,object[],Task<long>> saveSelection;
    readonly Func<Guid,string,Task> reportStatus;
    readonly Func<bool> canPublish;
    Guid connectionId;
    long selectionRevision;
    Button sync,sendTextButton;
    readonly ComboBox targetGroup=new ComboBox();
    readonly TextBox messageText=new TextBox();
    readonly Label sendStatus=new Label(),previewText=new Label();
    Guid pendingSend=Guid.Empty;
    bool sendingText;
    TaskCompletionSource<Tuple<string,string>> automatedSend;
    Guid automatedRequest;
    Dictionary<string,object> automatedAlbumReceipt;
    int automatedAlbumCount;
    readonly HashSet<string> sentRequests=new HashSet<string>(StringComparer.Ordinal);
    // Aggregate delivery evidence only; never store recipient identities.
    readonly Dictionary<string,Dictionary<string,object>> deliveryReceipts=new Dictionary<string,Dictionary<string,object>>(StringComparer.Ordinal);
    public Dictionary<string,object>[] CampaignDeliveryReceipts() {
        var rows=new List<Dictionary<string,object>>();
        var expired=new List<string>();
        foreach(var pair in deliveryReceipts){
            if((DateTime)pair.Value["observed_at"]<DateTime.UtcNow.AddMinutes(-30))expired.Add(pair.Key);
            else if(rows.Count<8)rows.Add(pair.Value);
        }
        foreach(var key in expired)deliveryReceipts.Remove(key);
        return rows.ToArray();
    }
    public void ConfirmCampaignDeliveryReceipt(Dictionary<string,object> row) {
        var key=TextValue(row,"group_jid")+":"+TextValue(row,"message_id");
        Dictionary<string,object> latest;
        if(deliveryReceipts.TryGetValue(key,out latest)&&Object.ReferenceEquals(latest,row))deliveryReceipts.Remove(key);
    }
    Dictionary<string,object> localVault;
    readonly JavaScriptSerializer json=new JavaScriptSerializer { MaxJsonLength=70*1024*1024 };
    Process process;
    StreamWriter pipe;
    bool closing,forgetting,ready,shutdownRequested,restartPending;
    DateTime lastBridgeResponse, connectionDeadline;
    readonly Random recoveryJitter=new Random();
    string boundAccountNumber="";
    bool accountConfirmed,accountRevoked;
    int generation,bridgeFailures;
    bool recoveryBlocked,ipcDiagnosticRecorded;
    DateTime nextBridgeStart;

    public WhatsApp(string profile,bool showGroups=false,Func<Guid,long,object[],Task<long>> saveSelection=null,Func<Guid,string,Task> reportStatus=null,Func<bool> canPublish=null,Func<string,string,Task<Dictionary<string,object>[]>> loadSources=null,bool showComposer=false,Func<string,string,Task<byte[]>> loadImage=null) : this(profile,showGroups,saveSelection,reportStatus,canPublish,loadSources,showComposer,loadImage,ConnectProfile.Teste,null) {}

    internal WhatsApp(string profile,bool showGroups,Func<Guid,long,object[],Task<long>> saveSelection,Func<Guid,string,Task> reportStatus,Func<bool> canPublish,Func<string,string,Task<Dictionary<string,object>[]>> loadSources,bool showComposer,Func<string,string,Task<byte[]>> loadImage,ConnectProfile environment,byte[] entropy,bool embedded=false) {
        this.environment=environment;this.entropy=entropy;
        this.saveSelection=saveSelection;this.reportStatus=reportStatus;this.canPublish=canPublish;this.loadSources=loadSources;this.loadImage=loadImage;
        var waHeartbeat=new Timer{Interval=15000};
        bool waHeartbeatBusy=false;
        waHeartbeat.Tick+=async delegate{
            if(restartPending&&!forgetting&&DateTime.UtcNow>=nextBridgeStart&&!HasActiveSend){
                restartPending=false;ConnectSession();
            }
            if(process!=null&&!forgetting){
                if(!HasActiveSend){
                    if(DateTime.UtcNow-lastBridgeResponse>=TimeSpan.FromSeconds(60)){RecoverBridge("IPC-TIMEOUT");return;}
                    if(!accountConfirmed&&DateTime.UtcNow>=connectionDeadline){RecoverBridge("CONEXAO-TIMEOUT");return;}
                }
                Send("ping",null);
            }
            if(!ready||!accountConfirmed||waHeartbeatBusy)return;
            waHeartbeatBusy=true;
            try{await ReportStatus("connected");}finally{waHeartbeatBusy=false;}
        };
        waHeartbeat.Start();
        FormClosed+=delegate{waHeartbeat.Dispose();};
        vault=Path.Combine(profile,"whatsapp-session.dat");
        runtime=Path.Combine(ConnectProfile.InstallFolder,ConnectVersion.Runtime);
        draftPath=Path.Combine(profile,"whatsapp-message-draft.dat");
        sendAuditPath=Path.Combine(profile,"whatsapp-send-audit.log");
        diagnosticPath=Path.Combine(profile,"whatsapp-diagnostico.log");
        Text=environment.AppName+" • WhatsApp"; Size=new Size(1024,700); MinimumSize=new Size(800,570); AutoScaleMode=AutoScaleMode.Dpi;
        BackColor=ConnectTheme.Background; ForeColor=ConnectTheme.Text; Font=new Font("Segoe UI",10);
        tabs.Dock=DockStyle.Fill;
        var status=Page("Estado");status.Controls.Add(LabelOf(environment.EnvironmentName+" • Conta WhatsApp vinculada localmente neste ambiente."));
        summary.Text="WhatsApp desconectado.";Format(summary);status.Controls.Add(summary);
        var pairing=Page("Conexão WhatsApp");pairing.Controls.Add(LabelOf("No telefone autorizado para "+environment.EnvironmentName+", abra Dispositivos conectados e escaneie o QR Code desta janela."));
        pair=Action("Conectar WhatsApp",ConnectSession);
        disconnect=Action("Desconectar WhatsApp",Disconnect);
        var actions=new FlowLayoutPanel{AutoSize=true,Dock=DockStyle.Top};actions.Controls.Add(pair);actions.Controls.Add(disconnect);
        pairing.Controls.Add(actions);Format(connection);connection.Text="Desconectado.";pairing.Controls.Add(connection);Format(accountStatus);pairing.Controls.Add(accountStatus);
        qr.Size=new Size(270,270);qr.SizeMode=PictureBoxSizeMode.Zoom;qr.AccessibleName="QR Code temporário do WhatsApp";pairing.Controls.Add(qr);
        var listing=new TabPage("Grupos"){BackColor=ConnectTheme.Background,ForeColor=ConnectTheme.Text};tabs.TabPages.Add(listing);
        groups.Dock=DockStyle.Fill;groups.BackColor=ConnectTheme.Surface;groups.ForeColor=ConnectTheme.Text;groups.View=View.Details;groups.FullRowSelect=true;
        groups.CheckBoxes=true;
        groups.Columns.Add("Grupo",250);groups.Columns.Add("Membros",75);groups.Columns.Add("Modo",70);groups.Columns.Add("Minha função",130);
        groups.Columns.Add("Enviar",100);groups.Columns.Add("Configurar",100);groups.Columns.Add("Último erro",95);
        groups.ItemChecked+=delegate(object sender,ItemCheckedEventArgs args){
            if(drawingGroups||!ready)return;
            string id=(string)args.Item.Tag;
            if(args.Item.Checked)selected.Add(id);else selected.Remove(id);
            ShowGroupStatus();RefreshComposerGroups();
        };
        var refresh=Action("Atualizar grupos",RefreshGroups);
        search.AccessibleName="Buscar grupos por nome";search.Width=180;
        search.TextChanged+=delegate{RenderGroups();};
        var groupTools=new FlowLayoutPanel{AutoSize=true,Dock=DockStyle.Top};
        groupTools.Controls.Add(LabelOf("Buscar grupo"));groupTools.Controls.Add(search);groupTools.Controls.Add(refresh);
        sync=new Button{Text="Sincronizar selecionados",AutoSize=true,Enabled=false};
        sync.Click+=async delegate{await SyncSelection();};
        groupTools.Controls.Add(sync);
        Format(groupStatus);groupStatus.Text="Conecte o WhatsApp para consultar grupos.";groupStatus.Dock=DockStyle.Bottom;
        Format(groupAccount);groupAccount.Dock=DockStyle.Bottom;groupAccount.Font=new Font("Segoe UI",9);groupAccount.ForeColor=ConnectTheme.Muted;
        listing.Controls.Add(groups);listing.Controls.Add(groupTools);listing.Controls.Add(groupStatus);listing.Controls.Add(groupAccount);
        var compose=BuildCampaignPage();
        var diagnostics=Page("Diagnóstico");Format(diagnostic);
        diagnostic.Text="A conexão e o QR Code ficam neste computador. Os diagnósticos mostram apenas estados e erros genéricos.";diagnostics.Controls.Add(diagnostic);
        diagnostics.Controls.Add(Action("Simular perda de conexão (sem desvincular)",SimulateConnectionLoss));
        ConnectTheme.Apply(this,tabs);
        ConnectTheme.ApplyContent(tabs);
        if(embedded){
            tabs.Dock=DockStyle.Fill;tabs.ItemSize=new Size(135,38);Controls.Add(tabs);
        }else{
            var back=Action("Voltar",Hide);back.Dock=DockStyle.Bottom;Controls.Add(back);
            Controls.Add(ConnectTheme.BuildShell(tabs,environment.EnvironmentName));
        }
        ConnectTheme.Primary(pair);ConnectTheme.Primary(sendTextButton);ConnectTheme.Primary(sync);
        ConnectTheme.Restyle(this);
        if(environment.IsProduction)sendStatus.Text="Produção: envio manual bloqueado; campanhas exigem opt-in e aprovação no servidor oficial.";
        if(showComposer)tabs.SelectedTab=compose;else if(showGroups)tabs.SelectedTab=listing;
        Shown+=delegate{ResumeSavedSession();};
        FormClosing+=delegate(object sender,FormClosingEventArgs args){
            if(!shutdownRequested&&args.CloseReason==CloseReason.UserClosing){args.Cancel=true;Hide();return;}
            closing=true;StopBridge();ClearQr();
        };
    }
    bool simulationInProgress;
    // Stop the child intentionally, preserving the encrypted vault and device/connection identity.
    // Do not use Disconnect(), logout, revoke, or create a replacement QR session.
    async void SimulateConnectionLoss(){
        if(simulationInProgress||closing||shutdownRequested||forgetting||restartPending||!CampaignSessionReady
           ||HasActiveSend||syncing||groupRefreshReply!=null||deliveryReceipts.Count!=0||!File.Exists(vault)){
            Notify("Simulação indisponível: confira a sessão e aguarde concluir os envios e recibos.");return;
        }
        if(MessageBox.Show("Use apenas com uma campanha de teste agendada. Os envios deste WhatsApp ficam suspensos até a reconexão. A sessão salva será preservada. Se a reconexão não ocorrer, haverá uma tentativa local após cinco minutos. Continuar?",
            "Testar reconexão preventiva",MessageBoxButtons.YesNo,MessageBoxIcon.Warning)!=DialogResult.Yes)return;
        if(!CampaignSessionReady||HasActiveSend||syncing||groupRefreshReply!=null||deliveryReceipts.Count!=0||!File.Exists(vault))return;
        simulationInProgress=true;
        StopBridge();
        int stoppedGeneration=generation;
        Notify("Simulação ativa. Sessão preservada. Aguardando reconexão preventiva do servidor.");
        try{
            await Task.Delay(TimeSpan.FromMinutes(5));
            if(!closing&&!shutdownRequested&&!forgetting&&generation==stoppedGeneration&&process==null&&File.Exists(vault)){
                Notify("Simulação encerrada: iniciando recuperação local de segurança.");
                ConnectSession();
            }
        }finally{simulationInProgress=false;}
    }
    internal void SelectSection(bool groups,bool composer){
        tabs.SelectedIndex=composer?3:groups?2:1;
    }
    internal bool UpdateOperationsPending {
        get{return HasActiveSend||syncing||groupRefreshReply!=null||forgetting||restartPending||simulationInProgress||loadingSources
            ||CampaignDeliveryReceipts().Length!=0;}
    }
    internal void ShutdownSession(){shutdownRequested=true;Close();}
    bool HasActiveSend { get { return sendingText||pendingSend!=Guid.Empty||automatedSend!=null; } }
    void RecoverBridge(string cause="PROCESSO"){
        if(closing||shutdownRequested||forgetting||restartPending)return;
        RecordSafeDiagnostic("RECUPERACAO-"+cause,new InvalidOperationException());
        StopBridge();
        if(recoveryBlocked||accountRevoked||!File.Exists(vault))return;
        int[] delays={5,15,30,60,120,240,300};
        nextBridgeStart=DateTime.UtcNow.AddSeconds(Math.Min(300,delays[Math.Min(bridgeFailures,delays.Length-1)]*(0.9+0.2*recoveryJitter.NextDouble())));
        bridgeFailures=Math.Min(bridgeFailures+1,delays.Length-1);
        restartPending=true;
        Notify("Bridge interrompida. Nova tentativa programada com a sessão salva.");
    }
    void BlockRecovery(){
        restartPending=false;
        recoveryBlocked=true;
        if(localVault!=null)SaveVault();
    }
    bool sessionInitialized;
    internal void ResumeSavedSession(){
        if(sessionInitialized)return;
        sessionInitialized=true;
        LoadDraft();
        if(File.Exists(vault))ConnectSession();
    }
    FlowLayoutPanel Page(string name) {
        var page=new TabPage(name){BackColor=ConnectTheme.Background,ForeColor=ConnectTheme.Text};tabs.TabPages.Add(page);
        var panel=new FlowLayoutPanel{Dock=DockStyle.Fill,FlowDirection=FlowDirection.TopDown,WrapContents=false,AutoScroll=true,Padding=new Padding(22)};
        page.Controls.Add(panel);return panel;
    }
    static void Format(Label value){value.AutoSize=true;value.MaximumSize=new Size(370,0);value.ForeColor=ConnectTheme.Muted;}
    static Label LabelOf(string text){var label=new Label{Text=text};Format(label);return label;}
    static Button Action(string label,System.Action handler){
        var button=new Button{Text=label,AutoSize=true,BackColor=ConnectTheme.Raised,ForeColor=ConnectTheme.Text};
        button.Click+=delegate{handler();};return button;
    }
    void Notify(string text){
        connection.Text=text;summary.Text=text;diagnostic.Text=text;
        pair.Enabled=process==null&&!forgetting;
        disconnect.Enabled=!forgetting;
    }

    // Never log raw exception messages, vault JSON, WhatsApp identifiers, QR codes, phone
    // numbers or file paths. Only locally-defined phases and coarse error classes are stored.
    static string SafeDiagnosticKind(Exception error){
        if(error is CryptographicException)return "DPAPI";
        if(error is UnauthorizedAccessException)return "PERMISSAO";
        if(error is IOException)return "ARQUIVO";
        if(error is InvalidOperationException||error is ArgumentException||error is FormatException)return "FORMATO";
        return "PROCESSAMENTO";
    }
    string RecordSafeDiagnostic(string phase,Exception error){
        string code="WA-"+phase+"-"+SafeDiagnosticKind(error);
        try{
            string entry=DateTime.UtcNow.ToString("u")+" "+code+Environment.NewLine;
            if(File.Exists(diagnosticPath)&&new FileInfo(diagnosticPath).Length>32768)
                File.WriteAllText(diagnosticPath,"");
            File.AppendAllText(diagnosticPath,entry);
        }catch{} // Diagnostic failure must never mutate the session or mask the original error.
        return code;
    }
    void ShowSafeFailure(string code){
        Notify("Falha ao processar a conexão protegida ("+code+"). Não use Desconectar. Consulte Diagnóstico.");
        diagnostic.Text=code+" • "+DateTime.Now.ToString("g")+
            "\nO diagnóstico não apaga o cofre. Não use Desconectar nem refaça o QR Code."+
            "\nRegistro local restrito: whatsapp-diagnostico.log (apenas data e código).";
    }

    DateTime? groupReadAt;
    void RefreshGroups(){
        if(ready&&accountConfirmed&&!syncing){groupReadAt=null;sync.Enabled=false;Send("groups",null);}
        else groupStatus.Text="Conecte o WhatsApp para consultar grupos.";
    }
    void ShowGroupStatus(){
        sync.Enabled=ready&&!syncing&&groupReadAt.HasValue&&saveSelection!=null;
        UpdateComposer();
        groupStatus.Text=groupRows.Count+" grupos • "+selected.Count+" selecionados localmente"
            +(groupReadAt.HasValue?" • consulta "+groupReadAt.Value.ToString("g"):"");
    }
    void RenderGroups(){
        drawingGroups=true;
        groups.BeginUpdate();
        try{
            groups.Items.Clear();
            foreach(var item in groupRows){
                string name=TextValue(item,"name"),id=TextValue(item,"id");
                if(name.IndexOf(search.Text.Trim(),StringComparison.CurrentCultureIgnoreCase)<0)continue;
                var row=new ListViewItem(name){Tag=id,Checked=selected.Contains(id)};
                string members=TextValue(item,"members");
                row.SubItems.Add(members.Length==0?"—":members);
                row.SubItems.Add(GroupMode(TextValue(item,"addressing_mode")));row.SubItems.Add(GroupRole(TextValue(item,"role")));
                row.SubItems.Add(GroupPermission(TextValue(item,"posting")));row.SubItems.Add(GroupPermission(TextValue(item,"settings")));
                string last;row.SubItems.Add(groupLastErrors.TryGetValue(id,out last)?last:"—");groups.Items.Add(row);
            }
        }finally{groups.EndUpdate();drawingGroups=false;}
    }
    sealed class GroupChoice {
        internal string Id,Name;
        public override string ToString(){return Name;}
    }
    void RefreshComposerGroups(){
        var currentChoice=targetGroup.SelectedItem as GroupChoice;
        string previous=currentChoice==null?null:currentChoice.Id;
        targetGroup.Items.Clear();
        foreach(var row in groupRows){
            string id=TextValue(row,"id");
            if(!selected.Contains(id)||TextValue(row,"name").IndexOf(destinationSearch.Text.Trim(),StringComparison.CurrentCultureIgnoreCase)<0)continue;
            targetGroup.Items.Add(new GroupChoice{Id=id,Name=TextValue(row,"name")});
        }
        if(targetGroup.Items.Count>0){
            if(!String.IsNullOrEmpty(draftGroupId))previous=draftGroupId;
            int index=-1;
            for(int i=0;i<targetGroup.Items.Count;i++)
                if(((GroupChoice)targetGroup.Items[i]).Id==previous){index=i;break;}
            targetGroup.SelectedIndex=index>=0?index:String.IsNullOrEmpty(previous)?0:-1;
            if(index>=0)draftGroupId="";
        }
        UpdateComposer();
    }
    void UpdateComposer(){
        if(sendTextButton==null)return;
        UpdatePhone();
        targetGroup.Enabled=ready&&!sendingText&&targetGroup.Items.Count>0;
        sendTextButton.Enabled=!environment.IsProduction&&ready&&!sendingText&&canPublish!=null&&canPublish()&&groupReadAt.HasValue&&
            targetGroup.SelectedItem is GroupChoice&&(campaignImage!=null||!String.IsNullOrWhiteSpace(CampaignText()))&&CampaignText().Length<=2000;
    }
    void SaveDraft(){SaveCampaignDraft();}
    bool SaveCampaignDraft(){
        try{
            var choice=targetGroup.SelectedItem as GroupChoice;
            var payload=json.Serialize(new {text=messageText.Text,group=choice==null?draftGroupId:choice.Id,title=campaignTitle.Text,cta=campaignCta.Text,
                image=campaignImage==null?null:Convert.ToBase64String(campaignImage),origin=campaignOrigin.Text,due=scheduledUtc.HasValue?scheduledUtc.Value.ToString("o"):null});
            byte[] bytes=ProtectedData.Protect(Utf8.GetBytes(payload),entropy,DataProtectionScope.CurrentUser);
            string temporary=draftPath+".new";
            File.WriteAllBytes(temporary,bytes);
            if(File.Exists(draftPath))File.Replace(temporary,draftPath,null);
            else File.Move(temporary,draftPath);
            sendStatus.Text="Rascunho salvo com proteção do usuário Windows.";return true;
        }catch{sendStatus.Text="Não foi possível salvar o rascunho neste computador.";return false;}
    }
    void LoadDraft(){
        if(!File.Exists(draftPath))return;
        try{
            var data=ProtectedData.Unprotect(File.ReadAllBytes(draftPath),entropy,DataProtectionScope.CurrentUser);
            var draft=json.Deserialize<Dictionary<string,object>>(Utf8.GetString(data));
            draftGroupId=TextValue(draft,"group");
            messageText.Text=TextValue(draft,"text");
            campaignOrigin.Text=TextValue(draft,"origin");
            campaignTitle.Text=TextValue(draft,"title");campaignCta.Text=TextValue(draft,"cta");
            RestoreCampaignMedia(TextValue(draft,"image"),TextValue(draft,"due"));
            RefreshComposerGroups();
            sendStatus.Text="Rascunho local restaurado.";
        }catch{sendStatus.Text="Não foi possível restaurar o rascunho protegido.";}
    }
    void AuditSend(string outcome){
        // Sem número, JID, conteúdo da mensagem ou identificador de destinatário.
        try{
            if(File.Exists(sendAuditPath)&&new FileInfo(sendAuditPath).Length>64000)File.Delete(sendAuditPath);
            File.AppendAllText(sendAuditPath,DateTime.UtcNow.ToString("u")+" "+outcome+Environment.NewLine);
        }catch{}
    }
    void PublishManualText(){
        if(environment.IsProduction||!ready||sendingText||automatedSend!=null||!groupReadAt.HasValue||pendingSend!=Guid.Empty||canPublish==null||!canPublish())return;
        var choice=targetGroup.SelectedItem as GroupChoice;
        string text=CampaignText();
        if(choice==null||!selected.Contains(choice.Id)||(campaignImage==null&&String.IsNullOrEmpty(text))||text.Length>2000)return;
        string question=environment.EnvironmentName+" • Enviar uma mensagem real para o grupo '"+choice.Name+"'?"+
            Environment.NewLine+Environment.NewLine+(campaignImage==null?"":"Imagem JPEG anexada."+Environment.NewLine)+text+
            Environment.NewLine+Environment.NewLine+"A ação não pode ser desfeita. Não haverá repetição automática.";
        if(MessageBox.Show(question,"Confirmar publicação real",
            MessageBoxButtons.YesNo,MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)!=DialogResult.Yes)return;
        if(!ready||process==null||!canPublish())return;
        pendingSend=Guid.NewGuid();
        sendingText=true;UpdateComposer();
        sendStatus.Text="Enviando ao WhatsApp. Não feche esta janela nem repita a operação.";
        try{
            if(campaignImage==null)pipe.WriteLine(json.Serialize(new {action="send_text",request_id=pendingSend.ToString(),
                group_jid=choice.Id,text=text}));
            else pipe.WriteLine(json.Serialize(new {action="send_image",request_id=pendingSend.ToString(),
                group_jid=choice.Id,text=text,image=Convert.ToBase64String(campaignImage)}));
        }catch{
            AuditSend("uncertain");
            pendingSend=Guid.Empty;sendingText=false;UpdateComposer();
            sendStatus.Text="Conexão interrompida. Resultado incerto: confira o grupo antes de reenviar.";
        }
    }
    // Remote control is intentionally limited to an already saved, bound session.
    // Never discard credentials, create a QR pairing or interrupt a send.
    internal bool RemoteReconnectReady(Guid expected){
        return expected!=Guid.Empty&&connectionId==expected&&!closing&&!shutdownRequested&&!forgetting
            &&ready&&accountConfirmed&&pipe!=null&&process!=null&&DateTime.UtcNow-lastBridgeResponse<TimeSpan.FromSeconds(30);
    }
    internal string RequestRemoteReconnect(Guid expected){
        if(expected==Guid.Empty||connectionId!=expected)return "connection_changed";
        if(closing||shutdownRequested||forgetting||recoveryBlocked||accountRevoked||!File.Exists(vault))return "no_saved_session";
        if(sendingText||pendingSend!=Guid.Empty||automatedSend!=null||syncing)return "busy";
        if(RemoteReconnectReady(expected)||restartPending||
            (process!=null&&DateTime.UtcNow-lastBridgeResponse<TimeSpan.FromSeconds(60)))return "attempting";
        if(process==null)ConnectSession();
        else RecoverBridge();
        return "attempting";
    }
    Guid groupRefreshRequest;
    TaskCompletionSource<object[]> groupRefreshReply;
    internal async Task<object[]> ReadRemoteGroups(Guid expected,Guid request){
        if(!RemoteReconnectReady(expected)||HasActiveSend||syncing||groupRefreshReply!=null)return null;
        var reply=new TaskCompletionSource<object[]>(TaskCreationOptions.RunContinuationsAsynchronously);
        groupRefreshRequest=request;groupRefreshReply=reply;
        int startedGeneration=generation;
        try{
            pipe.WriteLine(json.Serialize(new {action="refresh_groups",request_id=request}));
            if(await Task.WhenAny(reply.Task,Task.Delay(20000))!=reply.Task)return null;
            if(startedGeneration!=generation||!RemoteReconnectReady(expected))return null;
            return await reply.Task;
        }finally{groupRefreshReply=null;groupRefreshRequest=Guid.Empty;}
    }
    internal void ApplyRemoteGroupRevision(Guid expected,long revision){
        if(connectionId!=expected||localVault==null||revision<selectionRevision)return;
        selectionRevision=revision;SaveVault();
    }
    public Guid CampaignConnection { get { return connectionId; } }
    public bool CampaignSessionReady {
        get { return !closing&&!forgetting&&ready&&accountConfirmed&&pipe!=null&&process!=null
            &&connectionId!=Guid.Empty&&groupReadAt.HasValue&&DateTime.Now-groupReadAt.Value<TimeSpan.FromHours(24); }
    }
    public async Task<Tuple<string,string>> DispatchCampaignTextAsync(Guid request,string group,string text,bool trackDelivery=false) {
        if(!CampaignSessionReady||pendingSend!=Guid.Empty||automatedSend!=null||!selected.Contains(group)
            ||String.IsNullOrWhiteSpace(text)||text.Length>2000||request==Guid.Empty
            ||canPublish==null||!canPublish())return Tuple.Create("refused",(string)null);
        var completion=new TaskCompletionSource<Tuple<string,string>>(TaskCreationOptions.RunContinuationsAsynchronously);
        automatedSend=completion;automatedRequest=request;sendingText=true;UpdateComposer();
        try {
            pipe.WriteLine(json.Serialize(new {action="send_text",request_id=request.ToString(),group_jid=group,text=text,track_delivery=trackDelivery}));
            return await Task.WhenAny(completion.Task,Task.Delay(TimeSpan.FromSeconds(25)))==completion.Task
                ? await completion.Task : Tuple.Create("uncertain",(string)null);
        }catch{return Tuple.Create("uncertain",(string)null);}
        finally{automatedSend=null;automatedRequest=Guid.Empty;sendingText=false;UpdateComposer();}
    }
    public async Task<Tuple<string,string>> DispatchCampaignImageAsync(Guid request,string group,string caption,byte[] jpeg) {
        if(!CampaignSessionReady||pendingSend!=Guid.Empty||automatedSend!=null||!selected.Contains(group)
            ||caption==null||caption.Length>2000||jpeg==null||jpeg.Length<4||jpeg.Length>5*1024*1024
            ||jpeg[0]!=0xff||jpeg[1]!=0xd8||jpeg[2]!=0xff||request==Guid.Empty
            ||canPublish==null||!canPublish())return Tuple.Create("refused",(string)null);
        var completion=new TaskCompletionSource<Tuple<string,string>>(TaskCreationOptions.RunContinuationsAsynchronously);
        automatedSend=completion;automatedRequest=request;sendingText=true;UpdateComposer();
        try {
            pipe.WriteLine(json.Serialize(new {action="send_image",request_id=request.ToString(),
                group_jid=group,text=caption,image=Convert.ToBase64String(jpeg),track_delivery=true}));
            return await Task.WhenAny(completion.Task,Task.Delay(TimeSpan.FromSeconds(35)))==completion.Task
                ? await completion.Task : Tuple.Create("uncertain",(string)null);
        }catch{return Tuple.Create("uncertain",(string)null);}
        finally{automatedSend=null;automatedRequest=Guid.Empty;sendingText=false;UpdateComposer();}
    }
    // Staging-only album candidate. Existing single-media transport remains untouched.
    internal async Task<Tuple<string,string,Dictionary<string,object>>> DispatchCampaignAlbumAsync(Guid request,string group,List<Dictionary<string,object>> items) {
        var refused=Tuple.Create("refused",(string)null,(Dictionary<string,object>)null);
        if(!CampaignSessionReady||HasActiveSend||!selected.Contains(group)||request==Guid.Empty
            ||canPublish==null||!canPublish()||items==null||items.Count<2||items.Count>4)return refused;
        foreach(var item in items){
            object raw;var caption=TextValue(item,"text");
            if(caption.Length>1000||!item.TryGetValue("image",out raw)||!(raw is string))return refused;
            try{
                var bytes=Convert.FromBase64String((string)raw);
                if(bytes.Length<4||bytes.Length>1048576||bytes[0]!=255||bytes[1]!=216||bytes[bytes.Length-2]!=255||bytes[bytes.Length-1]!=217)return refused;
            }catch(FormatException){return refused;}
        }
        var completion=new TaskCompletionSource<Tuple<string,string>>(TaskCreationOptions.RunContinuationsAsynchronously);
        automatedSend=completion;automatedRequest=request;automatedAlbumCount=items.Count;automatedAlbumReceipt=null;sendingText=true;UpdateComposer();
        try {
            pipe.WriteLine(json.Serialize(new {action="send_album",request_id=request.ToString(),group_jid=group,track_delivery=true,items=items}));
            var result=await Task.WhenAny(completion.Task,Task.Delay(TimeSpan.FromSeconds(150)))==completion.Task
                ?await completion.Task:Tuple.Create("uncertain",(string)null);
            return Tuple.Create(result.Item1,result.Item2,automatedAlbumReceipt);
        }catch{return Tuple.Create("uncertain",(string)null,automatedAlbumReceipt);}
        finally{automatedAlbumReceipt=null;automatedAlbumCount=0;automatedSend=null;automatedRequest=Guid.Empty;sendingText=false;UpdateComposer();}
    }
    // Validate the returned prefix; accepted requires exactly one unique ID per photo.
    static Dictionary<string,object> SafeAlbumReceipt(Dictionary<string,object> result,int expected){
        object raw;
        if(!result.TryGetValue("album_receipt",out raw))return null;
        var album=raw as Dictionary<string,object>;
        if(album==null)return null;
        var parent=TextValue(album,"message_id");
        if(parent.Length==0||parent.Length>160)return null;
        if(!album.TryGetValue("media",out raw))return null;
        var rows=raw as IEnumerable;
        if(rows==null||raw is string)return null;
        var media=new List<object>();var seen=new HashSet<string>(StringComparer.Ordinal);seen.Add(parent);
        foreach(var child in rows){
            var row=child as Dictionary<string,object>;int index;
            if(row==null||!Int32.TryParse(TextValue(row,"index"),out index)||index!=media.Count||media.Count>=expected)break;
            var id=TextValue(row,"messageId");
            if(id.Length==0||id.Length>160||!seen.Add(id))break;
            media.Add(new {index=index,messageId=id});
        }
        return new Dictionary<string,object>{{"message_id",parent},{"media",media.ToArray()}};
    }
    // Candidate transport; no production or unapproved destination can reach this method.
    public async Task<Tuple<string,string>> DispatchCampaignFileAsync(Guid request,string group,string caption,byte[] bytes,string mime,string name) {
        if(!CampaignSessionReady||pendingSend!=Guid.Empty||automatedSend!=null||!selected.Contains(group)
            ||caption==null||caption.Length>1000||bytes==null||bytes.Length<8||bytes.Length>(mime=="application/pdf"?5:50)*1024*1024
            ||request==Guid.Empty||String.IsNullOrWhiteSpace(name)||name.Length>160
            ||name.IndexOfAny(System.IO.Path.GetInvalidFileNameChars())>=0
            ||(mime!="application/pdf"&&mime!="video/mp4"&&mime!="video/quicktime")
            ||(mime=="application/pdf"&&!name.EndsWith(".pdf",StringComparison.OrdinalIgnoreCase))
            ||(mime=="video/mp4"&&!name.EndsWith(".mp4",StringComparison.OrdinalIgnoreCase))
            ||(mime=="video/quicktime"&&!name.EndsWith(".mov",StringComparison.OrdinalIgnoreCase))
            ||canPublish==null||!canPublish())return Tuple.Create("refused",(string)null);
        var completion=new TaskCompletionSource<Tuple<string,string>>(TaskCreationOptions.RunContinuationsAsynchronously);
        automatedSend=completion;automatedRequest=request;sendingText=true;UpdateComposer();
        try {
            pipe.WriteLine(json.Serialize(new {action="send_file",request_id=request.ToString(),
                group_jid=group,text=caption,file=Convert.ToBase64String(bytes),mime=mime,name=name,track_delivery=true}));
            return await Task.WhenAny(completion.Task,Task.Delay(TimeSpan.FromSeconds(mime!="application/pdf"&&bytes.Length>5*1024*1024?80:40)))==completion.Task
                ? await completion.Task : Tuple.Create("uncertain",(string)null);
        }catch{return Tuple.Create("uncertain",(string)null);}
        finally{automatedSend=null;automatedRequest=Guid.Empty;sendingText=false;UpdateComposer();}
    }
    void ClearGroups(bool preserveSelection=false){
        sync.Enabled=false;
        groupRows.Clear();if(!preserveSelection)selected.Clear();groupReadAt=null;RenderGroups();
        groupStatus.Text="Conecte o WhatsApp para consultar grupos.";
        accountStatus.Text="";groupAccount.Text="";accountLabel="WhatsApp";groupLastErrors.Clear();
        RefreshComposerGroups();
    }
    async Task SyncSelection(){
        if(!ready||!accountConfirmed||syncing||groupRefreshReply!=null||!groupReadAt.HasValue||saveSelection==null||localVault==null)return;
        if(MessageBox.Show("Enviar esta seleção completa? Grupos desmarcados serão removidos da lista web desta conexão.",
            "Sincronizar grupos",MessageBoxButtons.YesNo,MessageBoxIcon.Question)!=DialogResult.Yes)return;
        var rows=new List<object>();
        foreach(var row in groupRows){
            string id=TextValue(row,"id");
            if(selected.Contains(id))rows.Add(new {group_jid=id,display_name=TextValue(row,"name"),participant_count=row["members"]});
        }
        syncing=true;sync.Enabled=false;groups.Enabled=false;var idAtStart=connectionId;
        try{
            var next=await saveSelection(idAtStart,selectionRevision,rows.ToArray());
            if(closing||idAtStart!=connectionId||localVault==null)return;
            selectionRevision=next;SaveVault();
            groupStatus.Text="Seleção sincronizada com o NeoPep.";
        }catch{
            if(!closing)groupStatus.Text="Não foi possível confirmar a sincronização. Confira a autorização, a rede e a disponibilidade do serviço.";
        }finally{
            syncing=false;
            if(!closing){groups.Enabled=true;sync.Enabled=ready&&groupReadAt.HasValue&&saveSelection!=null;}
        }
    }
    // ReportStatus handles remote failures itself. Observe background completion without
    // awaiting UI teardown or connection-state transitions (C# 5 compatible).
    static void ObserveStatus(Task operation){
        operation.ContinueWith(completed=>{
            if(completed.Exception!=null)completed.Exception.Handle(error=>true);
        },TaskContinuationOptions.OnlyOnFaulted);
    }
    readonly System.Threading.SemaphoreSlim waStatusGate=new System.Threading.SemaphoreSlim(1,1);
    async Task ReportStatus(string status){
        var target=connectionId;
        if(selectionRevision==0||reportStatus==null||target==Guid.Empty)return;
        await waStatusGate.WaitAsync();
        try{
            if(status=="connected"&&(!ready||!accountConfirmed||accountRevoked||connectionId!=target||forgetting||closing))return;
            await reportStatus(target,status);
            if(status=="revoked"&&connectionId==target){accountRevoked=true;if(localVault!=null)SaveVault();}
        }catch{}finally{waStatusGate.Release();}
    }
    void ClearQr(){var previous=qr.Image;qr.Image=null;if(previous!=null)previous.Dispose();}
    string OpenVault(){
        if(!File.Exists(vault))return null;
        var text=Utf8.GetString(ProtectedData.Unprotect(File.ReadAllBytes(vault),entropy,DataProtectionScope.CurrentUser));
        localVault=json.Deserialize<Dictionary<string,object>>(text);
        if(!Guid.TryParse(TextValue(localVault,"neo_connection"),out connectionId))connectionId=Guid.NewGuid();
        if(!Int64.TryParse(TextValue(localVault,"neo_revision"),out selectionRevision))selectionRevision=0;
        boundAccountNumber=TextValue(localVault,"neo_account_number");
        Boolean.TryParse(TextValue(localVault,"neo_account_revoked"),out accountRevoked);
        Boolean.TryParse(TextValue(localVault,"neo_reconnect_blocked"),out recoveryBlocked);
        var saved=localVault.ContainsKey("neo_selected")?localVault["neo_selected"] as IEnumerable:null;
        selected.Clear();
        if(saved!=null)foreach(object id in saved)if(id is string)selected.Add((string)id);
        return text;
    }
    void WriteVault(string value){
        if(value==null){localVault=null;connectionId=Guid.Empty;selectionRevision=0;boundAccountNumber="";accountRevoked=false;recoveryBlocked=false;File.Delete(vault);File.Delete(vault+".new");return;}
        localVault=json.Deserialize<Dictionary<string,object>>(value);
        if(connectionId==Guid.Empty)connectionId=Guid.NewGuid();
        SaveVault();
    }
    void SaveVault(){
        localVault["neo_connection"]=connectionId.ToString();
        localVault["neo_revision"]=selectionRevision;
        localVault["neo_account_number"]=boundAccountNumber;
        localVault["neo_account_revoked"]=accountRevoked;
        localVault["neo_reconnect_blocked"]=recoveryBlocked;
        localVault["neo_selected"]=new List<string>(selected).ToArray();
        File.WriteAllBytes(vault+".new",ProtectedData.Protect(Utf8.GetBytes(json.Serialize(localVault)),entropy,DataProtectionScope.CurrentUser));
        if(File.Exists(vault))File.Replace(vault+".new",vault,null);else File.Move(vault+".new",vault);
    }
    void ConnectSession(){
        if(closing||shutdownRequested||restartPending||forgetting||ready||process!=null)return;
        string phase="LEITURA";
        try{
            string existing=OpenVault();
            if(recoveryBlocked||accountRevoked){
                Notify("Reconexão suspensa. Confira o vínculo no telefone antes de iniciar outra sessão.");
                return;
            }
            phase="INICIALIZACAO";
            var start=new ProcessStartInfo(Path.Combine(runtime,"node.exe"),"windows-bridge.mjs") {
                WorkingDirectory=Path.Combine(runtime,"bridge"),UseShellExecute=false,CreateNoWindow=true,
                RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true,StandardOutputEncoding=Utf8
            };
            start.EnvironmentVariables.Remove("NODE_OPTIONS");start.EnvironmentVariables.Remove("NODE_PATH");
            var child=new Process{StartInfo=start,EnableRaisingEvents=true};
            int revision=++generation;
            child.OutputDataReceived+=delegate(object sender,DataReceivedEventArgs args){
                if(args.Data!=null)Dispatch(delegate{if(revision==generation)Receive(args.Data);});
            };
            child.ErrorDataReceived+=delegate {}; // stderr descartado, inclusive dados da biblioteca.
            child.Exited+=delegate{Dispatch(delegate{
                if(revision==generation)RecoverBridge();
            });};
            lastBridgeResponse=DateTime.UtcNow;
            connectionDeadline=lastBridgeResponse.AddSeconds(90);
            ipcDiagnosticRecorded=false;
            process=child;
            if(!child.Start())throw new InvalidOperationException();
            pipe=new StreamWriter(child.StandardInput.BaseStream,Utf8){AutoFlush=true};
            child.BeginOutputReadLine();child.BeginErrorReadLine();
            ClearQr();Notify("Iniciando conexão experimental…");
            Send("connect",existing);
        }catch(Exception error){
            string code=RecordSafeDiagnostic(phase,error);
            try{if(phase=="INICIALIZACAO")RecoverBridge("INICIALIZACAO");else StopBridge();}catch{}
            ShowSafeFailure(code);
        }
    }
    void Dispatch(System.Action action){
        if(closing||IsDisposed)return;
        try{BeginInvoke(action);}catch(InvalidOperationException){}
    }
    void Send(string action,string credential){
        try{pipe.WriteLine(json.Serialize(new {action=action,vault=credential}));}
        catch{if(forgetting)StopBridge();else RecoverBridge("IPC-ESCRITA");}
    }
    async void Disconnect(){
        if(forgetting)return;
        if(HasActiveSend){Notify("Aguarde a conclusão do envio antes de desconectar.");return;}
        if(syncing||groupRefreshReply!=null){Notify("Aguarde a atualização dos grupos antes de desconectar.");return;}
        forgetting=true;
        if(selectionRevision>0&&connectionId!=Guid.Empty&&reportStatus!=null&&!accountRevoked){
            try{
                await waStatusGate.WaitAsync();
                try{if(!accountRevoked){await reportStatus(connectionId,"revoked");accountRevoked=true;}}
                finally{waStatusGate.Release();}
            }catch{
                forgetting=false;
                Notify("Não foi possível desativar os grupos no NeoPep. Confira a conexão e tente novamente.");
                return;
            }
        }
        if(closing||shutdownRequested)return;
        restartPending=false;ready=false;ClearQr();ClearGroups();
        try{
            WriteVault(null);
            if(process==null){forgetting=false;Notify("Sessão local removida. Se houver vínculo remoto, remova-o em Dispositivos conectados no telefone.");return;}
            Notify("Encerrando e solicitando revogação…");Send("disconnect",null);
        }catch{StopBridge();Notify("Não foi possível apagar o cofre local. Confira as permissões do perfil do Windows.");}
    }
    static string TextValue(Dictionary<string,object> values,string key){object value;return values.TryGetValue(key,out value)?Convert.ToString(value):"";}
    void NoteInvalidEnvelope(){
        if(ipcDiagnosticRecorded)return;
        ipcDiagnosticRecorded=true;
        RecordSafeDiagnostic("IPC-ENVELOPE",new FormatException());
    }
    void Receive(string line){
        if(closing||String.IsNullOrWhiteSpace(line))return;
        if(line.Length>16*1024*1024){NoteInvalidEnvelope();return;}
        Dictionary<string,object> message;
        object typeField;
        try{
            message=json.Deserialize<Dictionary<string,object>>(line.TrimStart('\uFEFF'));
            if(message==null||!message.TryGetValue("type",out typeField)||!(typeField is string)||!message.ContainsKey("value")){
                NoteInvalidEnvelope();return;
            }
        }catch(ArgumentException){NoteInvalidEnvelope();return;}
        catch(InvalidOperationException){NoteInvalidEnvelope();return;}
        string phase="IPC-CONTEUDO";
        try{
            string type=(string)typeField,value=TextValue(message,"value");
            if(type=="pong"){lastBridgeResponse=DateTime.UtcNow;return;}
            if(type=="vault"){
                phase="CREDENCIAL";
                if(message["value"]==null){if(!forgetting)ObserveStatus(ReportStatus("revoked"));WriteVault(null);}
                else if(!forgetting)WriteVault(value);
            }else if(type=="state"){
                phase="ESTADO";
                if(value!="conectando"&&value!="aguardando_qr"&&value!="conectado"&&value!="reconectando"&&
                    value!="desconectando"&&value!="desconectado"&&value!="limpeza_local"&&value!="revogado"&&
                    value!="sessao_expirada"&&value!="sessao_substituida"&&value!="erro"&&value!="rede_indisponivel"){
                    NoteInvalidEnvelope();return;
                }
                bool wasReady=ready;
                ready=value=="conectado";
                if(wasReady&&!ready)ObserveStatus(ReportStatus(value=="revogado"?"revoked":"disconnected"));
                if(value!="aguardando_qr")ClearQr();
                if(!ready){
                    accountConfirmed=false;
                    if(value=="conectando"||value=="reconectando"){sync.Enabled=false;groupReadAt=null;groups.Items.Clear();}
                    else ClearGroups(true);
                }
                switch(value){
                    case "conectando": connectionDeadline=DateTime.UtcNow.AddSeconds(90);Notify("Conectando…");break;
                    case "aguardando_qr": connectionDeadline=DateTime.MaxValue;Notify("Escaneie o QR Code no telefone de teste.");break;
                    case "conectado": connectionDeadline=DateTime.UtcNow.AddSeconds(30);Notify("WhatsApp conectado. Consulte os grupos na aba Grupos.");break;
                    case "reconectando": connectionDeadline=DateTime.UtcNow.AddSeconds(390);Notify("Rede interrompida. Reconectando…");break;
                    case "desconectando": break;
                    case "desconectado": StopBridge();Notify("Sessão desconectada e removida.");break;
                    case "limpeza_local": StopBridge();Notify("Sessão local removida. Revogue também em Dispositivos conectados no telefone.");break;
                    case "revogado": if(File.Exists(vault))BlockRecovery();StopBridge();Notify("Vínculo revogado pelo WhatsApp. Conecte novamente para gerar outro QR.");break;
                    case "sessao_expirada": BlockRecovery();StopBridge();Notify("O WhatsApp solicitou nova autenticação. O vínculo local foi preservado.");break;
                    case "sessao_substituida": BlockRecovery();StopBridge();Notify("Sessão substituída em outro dispositivo. Confira o telefone antes de reconectar.");break;
                    case "erro": RecoverBridge("BRIDGE-ERRO");break;
                    case "rede_indisponivel": RecoverBridge("REDE-INDISPONIVEL");break;
                    default: NoteInvalidEnvelope();break;
                }
            }else if(type=="qr"&&!forgetting&&!ready&&value.Length<500000){
                phase="QR";
                using(var data=new MemoryStream(Convert.FromBase64String(value)))
                using(var image=Image.FromStream(data)){ClearQr();qr.Image=new Bitmap(image);}
            }else if(type=="account"&&ready&&!forgetting){
                phase="CONTA";
                var account=message["value"] as Dictionary<string,object>;
                if(account!=null){
                    string name=TextValue(account,"name"),number=TextValue(account,"number");
                    accountStatus.Text=(name+(number.Length==0?"":" +"+number)).Trim();
                    string cleanName=System.Text.RegularExpressions.Regex.Replace(name,@"[\p{Cc}\p{Cf}]+"," ").Trim();
                    if(!System.Text.RegularExpressions.Regex.IsMatch(number,@"\A[0-9]{6,15}\z"))number="";
                    if(accountRevoked||(boundAccountNumber.Length>0&&number!=boundAccountNumber)){
                        accountConfirmed=false;ClearGroups();
                        if(number.Length>0){BlockRecovery();StopBridge();}
                        else RecoverBridge("CONTA-NAO-CONFIRMADA");
                        if(!accountRevoked)ObserveStatus(ReportStatus(number.Length>0?"revoked":"disconnected"));
                        Notify("A conta da sessão mudou ou não pôde ser confirmada. Confira o vínculo no telefone.");
                        return;
                    }
                    bridgeFailures=0;accountConfirmed=true;
                    if(number.Length>0&&boundAccountNumber!=number){
                        boundAccountNumber=number;
                        if(localVault!=null)SaveVault();
                    }
                    string suffix=number.Length==0?"":" (+"+number+")";
                    if(cleanName.Length==0)cleanName="WhatsApp";
                    if(cleanName.Length>80-suffix.Length)cleanName=cleanName.Substring(0,80-suffix.Length);
                    accountLabel=cleanName+suffix;groupAccount.Text="Conta conectada: "+accountLabel;
                    RefreshGroups();ObserveStatus(ReportStatus("connected"));
                }
            }else if(type=="groups_refresh_result"&&groupRefreshReply!=null){
                var response=message["value"] as Dictionary<string,object>;
                if(response!=null&&TextValue(response,"request_id")==groupRefreshRequest.ToString()){
                    var rows=response["rows"] as IEnumerable;
                    if(rows==null)groupRefreshReply.TrySetResult(null);
                    else{
                        var snapshot=new List<object>();
                        foreach(Dictionary<string,object> row in rows)
                            snapshot.Add(new {group_jid=TextValue(row,"id"),display_name=TextValue(row,"name"),participant_count=row["members"]});
                        groupRefreshReply.TrySetResult(snapshot.ToArray());
                    }
                }
            }else if(type=="groups_loading"&&ready){
                phase="GRUPOS_ESPERA";
                groupStatus.Text="Consultando grupos…";
            }else if(type=="groups"&&ready&&!forgetting){
                phase="GRUPOS";
                groupRows.Clear();
                var rows=message["value"] as IEnumerable;
                if(rows!=null)foreach(Dictionary<string,object> item in rows)groupRows.Add(item);
                selected.IntersectWith(groupRows.ConvertAll(item=>TextValue(item,"id")));
                groupReadAt=DateTime.Now;RenderGroups();ShowGroupStatus();RefreshComposerGroups();
            }else if(type=="delivery_receipt"&&ready&&!forgetting){
                phase="ENTREGA";
                var row=message["value"] as Dictionary<string,object>;
                if(row!=null){
                    var jid=TextValue(row,"group_jid");var id=TextValue(row,"message_id");var status=TextValue(row,"status");
                    if(System.Text.RegularExpressions.Regex.IsMatch(jid,@"\A[0-9-]{1,64}@g[.]us\z")&&id.Length>0&&id.Length<=160&&(status=="server_ack"||status=="delivery_ack"||status=="send_error")){
                        var key=jid+":"+id;Dictionary<string,object> previous;
                        if(deliveryReceipts.TryGetValue(key,out previous)&&(TextValue(previous,"status")=="delivery_ack"||(TextValue(previous,"status")=="send_error"&&status=="server_ack")))return;
                        if(status=="send_error"){var code=TextValue(row,"error_code");row["error_code"]=System.Text.RegularExpressions.Regex.IsMatch(code,@"\A[0-9]{1,5}\z")?code:"unknown";
                            if(groupLastErrors.Count<500||groupLastErrors.ContainsKey(jid)){groupLastErrors[jid]=TextValue(row,"error_code");RenderGroups();}}
                        if(deliveryReceipts.Count<256||deliveryReceipts.ContainsKey(key)){row["observed_at"]=DateTime.UtcNow;deliveryReceipts[key]=row;}
                    }
                }
            }else if(type=="send_result"){
                phase="RESULTADO";
                var result=message["value"] as Dictionary<string,object>;
                if(result!=null&&automatedSend!=null&&TextValue(result,"request_id")==automatedRequest.ToString()){
                    var outcome=TextValue(result,"status");
                    var receipt=TextValue(result,"message_id");
                    var accepted=outcome=="accepted"&&!String.IsNullOrWhiteSpace(receipt);
                    if(automatedAlbumCount>0){
                        automatedAlbumReceipt=SafeAlbumReceipt(result,automatedAlbumCount);
                        var media=automatedAlbumReceipt==null?null:automatedAlbumReceipt["media"] as object[];
                        accepted=accepted&&media!=null&&media.Length==automatedAlbumCount&&TextValue(automatedAlbumReceipt,"message_id")==receipt;
                        // A known partial album is uncertain, even if the bridge reports rejection.
                        if(automatedAlbumReceipt!=null&&!accepted)outcome="uncertain";
                    }
                    automatedSend.TrySetResult(Tuple.Create(accepted?"accepted":outcome=="rejected"?"refused":"uncertain",
                        accepted?receipt:null));
                }
                if(result!=null&&pendingSend!=Guid.Empty&&TextValue(result,"request_id")==pendingSend.ToString()){
                    var status=TextValue(result,"status");
                    if(status=="accepted"){
                        sendStatus.Text="Mensagem aceita pelo WhatsApp. Confirme entrega e leitura no telefone.";
                        messageText.Clear();
                    }else if(status=="rejected"){
                        sendStatus.Text="Envio recusado: "+TextValue(result,"reason");
                    }else{
                        sendStatus.Text="Resultado incerto. Confira no WhatsApp antes de tentar novamente. Não será reenviado automaticamente.";
                    }
                    AuditSend(status=="accepted"?"accepted":status=="rejected"?"rejected":"uncertain");
                    sentRequests.Add(pendingSend.ToString());
                    pendingSend=Guid.Empty;sendingText=false;UpdateComposer();
                }
            }else if(type=="error"&&value=="grupos_indisponiveis"){
                phase="GRUPOS_ERRO";
                groupStatus.Text="Não foi possível consultar grupos. Use Atualizar grupos para tentar novamente.";
            }
        }catch(Exception error){
            string code=RecordSafeDiagnostic(phase,error);
            if(phase=="CREDENCIAL"||phase=="ESTADO"){try{BlockRecovery();StopBridge();}catch{StopBridge();}}
            ShowSafeFailure(code);
        }
    }
    void StopBridge(){
        if(ready)ObserveStatus(ReportStatus("disconnected"));
        ++generation;ready=false;accountConfirmed=false;forgetting=false;deliveryReceipts.Clear();
        if(groupRefreshReply!=null)groupRefreshReply.TrySetResult(null);
        if(automatedSend!=null)automatedSend.TrySetResult(Tuple.Create("uncertain",(string)null));
        if(pendingSend!=Guid.Empty){
            AuditSend("uncertain");
            sendStatus.Text="Conexão encerrada durante envio: resultado incerto. Consulte o grupo antes de tentar novamente.";
            pendingSend=Guid.Empty;sendingText=false;
        }
        UpdateComposer();
        if(pipe!=null){try{pipe.Dispose();}catch{}pipe=null;}
        var child=process;process=null;
        if(child!=null){
            try{if(!child.WaitForExit(200))child.Kill();}catch(InvalidOperationException){}
            child.Dispose();
        }
        ClearQr();ClearGroups(true);
    }
}
