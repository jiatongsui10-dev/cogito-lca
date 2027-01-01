import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.*;
import java.util.stream.Stream;
import java.util.zip.ZipFile;
import javax.xml.stream.*;

import com.google.gson.*;
import org.apache.commons.compress.archivers.sevenz.SevenZFile;
import org.openlca.core.database.*;
import org.openlca.core.database.upgrades.Upgrades;
import org.openlca.core.io.ImportLog;
import org.openlca.core.library.*;
import org.openlca.core.model.ModelType;
import org.openlca.core.model.RootEntity;
import org.openlca.jsonld.*;
import org.openlca.jsonld.input.JsonImport;
import org.openlca.jsonld.output.JsonExport;

/// Reads openLCA backups (.zolca) and JSON-LD, ecoSpold 1, ecoSpold 2, ILCD, SimaPro CSV and Excel process files with GreenDelta's
/// own open-source readers and writes every object as one line of openLCA JSON to standard output. Also the other way.
///
///   Convert read <folder with the files> <empty work folder> <JSON file with units>
///   Convert inspect <folder with the files> <empty work folder>   names the openLCA libraries in the files, without reading their data
///   Convert write <file with one JSON object per line> <empty work folder> <result file> <jsonld|zolca|library|ecospold1|ilcd|simapro|excel> [name]
///
/// Lines: {"library":{…}} what was found in a library and what was read from it, {"stage":…,"done":…,"total":…} progress, {"found":…,"version":…}, {"object":{…}}, {"problem":…,"count":…},
/// and at the end {"end":true} or {"error":…}.
public class Convert{
  static final class Stop extends RuntimeException{Stop(String m){super(m);}}
  static PrintStream out;
  static final Gson gson=new Gson();
  static Path work;

  public static void main(String[] args){
    out=new PrintStream(new BufferedOutputStream(new FileOutputStream(FileDescriptor.out),1<<16),false,StandardCharsets.UTF_8);
    System.setOut(System.err);
    // The app closes this pipe when it ends or the person cancels.
    var watch=new Thread(()->{try{while(System.in.read()>=0){}}catch(IOException e){}Runtime.getRuntime().halt(3);});watch.setDaemon(true);watch.start();
    int code=0;
    try{
      work=Path.of(args[2]);
      System.setProperty("derby.stream.error.file",work.resolve("derby.log").toString());
      // The working copy is thrown away, so it need not survive a power cut.
      System.setProperty("derby.system.durability","test");
      System.setProperty("derby.storage.pageCacheSize","20000");
      if(args[0].equals("write")){var c=new Convert();c.name=args.length>5?args[5]:"Library";c.export(Path.of(args[1]),Path.of(args[3]),args[4]);}
      else if(args[0].equals("inspect"))inspect(Path.of(args[1]));
      else new Convert().run(Path.of(args[1]),Path.of(args[3]));
      line("end",true);
    }catch(Stop e){line("error",e.getMessage());code=2;}
    catch(OutOfMemoryError e){line("error","This computer has too little free memory for this file");code=2;}
    catch(Throwable e){e.printStackTrace();line("error","The file could not be read: "+(e.getMessage()==null?e.getClass().getSimpleName():e.getMessage()));code=2;}
    out.flush();Runtime.getRuntime().halt(code);
  }
  static synchronized void line(Object... pairs){
    var o=new JsonObject();for(int i=0;i<pairs.length;i+=2)o.add((String)pairs[i],gson.toJsonTree(pairs[i+1]));
    out.println(gson.toJson(o));
    if(!o.has("object"))out.flush();
  }
  static long last;
  static synchronized void progress(String stage,int done,int total){
    long now=System.currentTimeMillis();if(done!=0&&done!=total&&now-last<250)return;last=now;line("stage",stage,"done",done,"total",total);
  }

  enum Kind{ES1,ES2,ILCD,CSV,XLSX}
  // XML and spold files outside of an archive, or taken out of one.
  record Loose(Path file,Kind kind,String folder){}
  final List<Loose> loose=new ArrayList<>();
  final Map<Kind,List<File>> zips=new EnumMap<>(Kind.class);
  final List<Path> databases=new ArrayList<>(),packages=new ArrayList<>(),libraries=new ArrayList<>();
  final Map<String,Integer> problems=new LinkedHashMap<>();
  int extracted=0;boolean mixed=false;

  void run(Path input,Path units)throws Exception{
    progress("read",0,0);
    var files=list(input);
    for(var f:files)look(f,0);
    int kinds=(databases.isEmpty()?0:1)+(packages.isEmpty()?0:1)+(int)Stream.of(Kind.values()).filter(k->zips.containsKey(k)||loose.stream().anyMatch(l->l.kind==k)).count();
    if(kinds==0&&!libraries.isEmpty()){alone();report();problems.forEach((text,n)->line("problem",text,"count",n));return;}
    if(kinds==0)throw new Stop("No openLCA, ecoSpold, ILCD, SimaPro CSV or Excel process data was found in this file");
    if(databases.size()>1)throw new Stop("Open one openLCA backup at a time");
    if(!databases.isEmpty()){
      if(kinds>1)throw new Stop("Open the openLCA backup separately from the other files");
      backup(databases.getFirst());
    }else if(!packages.isEmpty()){
      if(kinds>1)throw new Stop("Open the openLCA JSON-LD package separately from the other files");
      for(var f:packages)jsonld(f);
    }else imported(units);
    report();
    problems.forEach((text,n)->line("problem",text,"count",n));
  }
  static List<Path> list(Path dir)throws IOException{try(var s=Files.walk(dir)){return s.filter(Files::isRegularFile).sorted().toList();}}

  // ---- What is in the files?
  void look(Path file,int depth)throws Exception{
    var name=file.getFileName().toString().toLowerCase(Locale.ROOT);
    if(name.endsWith(".zolca")||name.endsWith(".zip")){
      try(var zip=new ZipFile(file.toFile())){lookInZip(file,zip,depth);}
      catch(java.util.zip.ZipException e){throw new Stop("\""+file.getFileName()+"\" is damaged or not complete");}
    }else if(name.endsWith(".7z")){
      var to=Files.createDirectories(work.resolve("7z"+extracted++));unpack7z(file,to);
      for(var f:list(to))look(f,depth+1);
    }else if(name.endsWith(".xlsx")){loose.add(new Loose(file,Kind.XLSX,null));
    }else if(name.endsWith(".csv")){
      try(var in=Files.newInputStream(file)){if(simapro(in))loose.add(new Loose(file,Kind.CSV,null));}
    }else if(name.endsWith(".spold")||name.endsWith(".xml")){
      try(var in=new BufferedInputStream(Files.newInputStream(file))){var l=classify(file,in);if(l!=null)loose.add(l);}
    }
  }
  static boolean simapro(InputStream in)throws IOException{var start=new String(in.readNBytes(200),StandardCharsets.ISO_8859_1);return start.contains("{SimaPro ")||start.contains("{CSV separator");}
  void lookInZip(Path file,ZipFile zip,int depth)throws Exception{
    var entries=zip.stream().filter(e->!e.isDirectory()).toList();
    for(var e:entries)if(e.getName().matches("(.*[/\\\\])?service\\.properties")){
      var to=Files.createDirectories(work.resolve("db"));unzip(zip,entries,to,"unpack");
      try(var s=Files.walk(to)){databases.addAll(s.filter(Files::isDirectory).filter(d->Derby.isDerbyFolder(d.toFile())).toList());}
      if(databases.isEmpty())throw new Stop("This backup holds no openLCA database");
      return;
    }
    if(file.getFileName().toString().toLowerCase(Locale.ROOT).endsWith(".zolca"))throw new Stop("This backup holds no openLCA database");
    if(entries.stream().anyMatch(e->e.getName().equals("library.json"))){libraries.add(file);return;}
    if(entries.stream().anyMatch(e->e.getName().endsWith(".json")&&ModelPath.typeOf(e.getName().split("/")[0]).isPresent())){packages.add(file);return;}
    Kind kind=null;boolean plain=true;int nested=0;
    for(var e:entries){
      var n=e.getName().toLowerCase(Locale.ROOT);
      if(n.matches(packed)){nested++;continue;}
      if(n.endsWith(".spold")){kind=Kind.ES2;break;}
      if(n.endsWith(".xml")&&!n.contains("/masterdata/")&&!n.startsWith("masterdata/")){
        try(var in=zip.getInputStream(e)){var l=classify(Path.of(e.getName().replaceAll(".*[/\\\\]","")),new BufferedInputStream(in));if(l!=null){kind=l.kind;plain=l.folder==null||inFolder(e.getName(),l.folder);if(kind!=Kind.ES2||l.file!=null)break;}}
      }
    }
    boolean spold=entries.stream().anyMatch(e->e.getName().toLowerCase(Locale.ROOT).endsWith(".spold"));
    if(kind==null){
      if(nested==0||depth>1)return;
      var to=Files.createDirectories(work.resolve("zip"+extracted++));
      unzip(zip,entries.stream().filter(e->e.getName().toLowerCase(Locale.ROOT).matches(packed)).toList(),to,"unpack");
      for(var f:list(to))look(f,depth+1);
    }else if(kind==Kind.ES2&&!spold||kind==Kind.ILCD&&!plain){
      // The readers expect the usual names and folders, so such files are sorted first.
      var to=Files.createDirectories(work.resolve("zip"+extracted++));unzip(zip,entries,to,"unpack");
      for(var f:list(to))look(f,depth+1);
    }else zips.computeIfAbsent(kind,k->new ArrayList<>()).add(file.toFile());
  }
  // Files in an archive that are taken out and looked at one by one.
  static final String packed=".*\\.(zip|7z|zolca|csv|xlsx)";
  static boolean inFolder(String entry,String folder){var p=entry.split("[/\\\\]");return p.length>1&&p[p.length-2].equalsIgnoreCase(folder);}
  static final Map<String,String> ilcd=Map.of("processDataSet","processes","flowDataSet","flows","flowPropertyDataSet","flowproperties","unitGroupDataSet","unitgroups",
    "contactDataSet","contacts","sourceDataSet","sources","LCIAMethodDataSet","lciamethods","lifeCycleModelDataSet","lifecyclemodels");
  static XMLInputFactory xml(){var f=XMLInputFactory.newInstance();f.setProperty(XMLInputFactory.SUPPORT_DTD,false);f.setProperty(XMLInputFactory.IS_SUPPORTING_EXTERNAL_ENTITIES,false);return f;}
  static Loose classify(Path file,InputStream in){
    try{
      var r=xml().createXMLStreamReader(in);while(r.hasNext()&&r.next()!=XMLStreamConstants.START_ELEMENT){}
      var tag=r.getLocalName();var ns=String.valueOf(r.getNamespaceURI());
      if(tag.equals("ecoSpold"))return new Loose(file,ns.toLowerCase(Locale.ROOT).contains("ecospold02")?Kind.ES2:Kind.ES1,null);
      return ilcd.containsKey(tag)?new Loose(file,Kind.ILCD,ilcd.get(tag)):null;
    }catch(Exception e){return null;}
  }

  // ---- Unpacking. Names inside an archive must not lead out of the work folder.
  static Path inside(Path dir,String name){
    var p=dir.resolve(name.replace('\\','/')).normalize();if(!p.startsWith(dir)||p.equals(dir))throw new Stop("This archive holds a file name that is not allowed");return p;
  }
  static void unzip(ZipFile zip,List<? extends java.util.zip.ZipEntry> entries,Path to,String stage)throws IOException{
    int n=0;room(to,entries.stream().mapToLong(e->Math.max(0,e.getSize())).sum());
    for(var e:entries){
      progress(stage,n++,entries.size());var p=inside(to,e.getName());Files.createDirectories(p.getParent());
      try(var in=zip.getInputStream(e)){Files.copy(in,p,StandardCopyOption.REPLACE_EXISTING);}
    }
    progress(stage,n,n);
  }
  // The unpacked files and the new database both need space.
  static void room(Path dir,long size)throws IOException{
    long need=size*2,free=Files.getFileStore(dir).getUsableSpace();
    if(free<need)throw new Stop("Not enough free disk space: about "+(need/1_000_000_000+1)+" GB is needed and "+free/1_000_000_000+" GB is free");
  }
  static void unpack7z(Path file,Path to)throws IOException{
    try(var z=SevenZFile.builder().setPath(file).get()){
      int total=0,n=0;long size=0;for(var e:z.getEntries())if(!e.isDirectory()){total++;size+=e.getSize();}
      room(to,size);
      for(var e=z.getNextEntry();e!=null;e=z.getNextEntry()){
        if(e.isDirectory())continue;progress("unpack",n++,total);var p=inside(to,e.getName());Files.createDirectories(p.getParent());
        try(var in=z.getInputStream(e)){Files.copy(in,p,StandardCopyOption.REPLACE_EXISTING);}
      }
    }
  }

  // ---- openLCA backup
  void backup(Path folder)throws Exception{
    try(var s=Files.list(folder)){for(var f:s.filter(f->f.toString().endsWith(".lck")).toList())Files.delete(f);}
    progress("open",0,0);
    int version;
    try(var con=java.sql.DriverManager.getConnection("jdbc:derby:"+folder.toString().replace('\\','/'));var st=con.createStatement();var r=st.executeQuery("SELECT version FROM openlca_version")){r.next();version=r.getInt(1);}
    catch(java.sql.SQLException e){e.printStackTrace();throw new Stop("This backup holds no openLCA database that can be opened");}
    try{java.sql.DriverManager.getConnection("jdbc:derby:"+folder.toString().replace('\\','/')+";shutdown=true").close();}catch(java.sql.SQLException expected){}
    line("found","zolca","version",version);
    if(version>IDatabase.CURRENT_VERSION)throw new Stop("This backup comes from a newer openLCA version than this program can read");
    try(var db=new Derby(folder.toFile())){
      if(version<IDatabase.CURRENT_VERSION){progress("upgrade",0,0);Upgrades.on(db);}
      if(db.getVersion()!=IDatabase.CURRENT_VERSION)throw new Stop("This backup comes from an openLCA version that is too old to read");
      var libraries=List.copyOf(db.getLibraries());
      if(!libraries.isEmpty())resolve(db,libraries);
      write(db);
      // System dynamics models lie as XMILE files next to the database.
      var models=folder.resolve("_olca_").resolve("sd-models");
      if(Files.isDirectory(models))for(var f:list(models)){
        var n=f.getFileName().toString();var id=f.getParent().getFileName().toString();if(!n.matches("(?i).+\\.(xmile|xml)")||!f.getParent().getParent().equals(models))continue;
        line("dynamics",id,"name",n.replaceFirst("\\.[^.]+$",""),"xmile",Files.readString(f));
      }
    }
  }

  // ---- What a library package holds, known before anything is read.
  static void inspect(Path input)throws Exception{
    for(var f:list(input)){
      var n=f.getFileName().toString();if(n.toLowerCase(Locale.ROOT).endsWith(".zolca")){line("database",n);continue;}if(!n.toLowerCase(Locale.ROOT).endsWith(".zip"))continue;
      try(var zip=new ZipFile(f.toFile())){
        for(var name:List.of("olca-schema.json","openlca.json")){var e=zip.getEntry(name);if(e==null)continue;var o=json(zip,e);if(o.has("libraries")&&o.get("libraries").isJsonArray()){var ids=new TreeSet<String>();for(var x:o.getAsJsonArray("libraries"))ids.add(x.isJsonObject()?x.getAsJsonObject().get("id").getAsString():x.getAsString());line("uses",ids,"file",n);}}
        var parts=new TreeMap<String,List<java.util.zip.ZipEntry>>();for(var e:zip.stream().filter(e->!e.isDirectory()).toList()){var m=java.util.regex.Pattern.compile("(dependencies[/\\\\][^/\\\\]+[/\\\\])?([^/\\\\]+)").matcher(e.getName());if(m.matches())parts.computeIfAbsent(m.group(1)==null?"":m.group(1),k->new ArrayList<>()).add(e);}
        for(var part:parts.entrySet()){
          var by=new HashMap<String,java.util.zip.ZipEntry>();for(var e:part.getValue())by.put(e.getName().substring(part.getKey().length()),e);
          if(!by.containsKey("library.json"))continue;var info=json(zip,by.get("library.json"));var names=by.keySet();var o=new JsonObject();
          Predicate<String> any=x->names.stream().anyMatch(k->k.equals(x+".npy")||k.equals(x+".npz"));
          o.addProperty("file",n);for(var k:List.of("name","description"))if(info.has(k)&&info.get(k).isJsonPrimitive())o.add(k,info.get(k));
          o.add("needs",info.has("dependencies")&&info.get("dependencies").isJsonArray()?info.get("dependencies"):new JsonArray());
          o.addProperty("regional",info.has("isRegionalized")&&info.get("isRegionalized").getAsBoolean());
          o.addProperty("encrypted",names.stream().anyMatch(k->k.endsWith(".enc")));o.addProperty("totals",!any.test("A")&&any.test("INV"));
          o.addProperty("uncertain",any.test("A_utype")||any.test("B_utype")||any.test("C_utype"));
          int processes=0,categories=0;var meta=by.get("meta.zip");
          if(meta!=null)try(var in=new java.util.zip.ZipInputStream(new BufferedInputStream(zip.getInputStream(meta)))){for(var e=in.getNextEntry();e!=null;e=in.getNextEntry())if(e.getName().endsWith(".json")){if(e.getName().startsWith("processes/"))processes++;else if(e.getName().startsWith("lcia_categories/"))categories++;}}
          o.addProperty("processes",processes);o.addProperty("categories",categories);line("library",o);
        }
      }catch(java.util.zip.ZipException e){throw new Stop("\""+n+"\" is damaged or not complete");}
    }
  }
  // The distributions of a library. openLCA writes them, but never reads them again. They are written for the exchange as it was: in its
  // own unit, before allocation and before the process was scaled to one unit of its product. The matrix has the value after all that.
  static final class Spread{
    final org.openlca.core.matrix.format.ByteMatrixReader type;final org.openlca.core.matrix.format.MatrixReader[] u=new org.openlca.core.matrix.format.MatrixReader[3];final int[] counts;
    Spread(Library lib,String matrix,int[] counts){
      this.counts=counts;type=org.openlca.core.matrix.io.NpyMatrix.readBytes(lib.folder(),matrix+"_utype").orElse(null);
      if(type!=null)for(int i=0;i<3;i++)u[i]=org.openlca.core.matrix.io.NpyMatrix.read(lib.folder(),matrix+"_u"+i).orElse(null);
    }
    double of(int i,int row,int col){return u[i]==null||row>=u[i].rows()||col>=u[i].columns()?0:u[i].get(row,col);}
    // The distribution for a value: its kind and its three numbers, or null. counts: as written, fitted to the value, left out.
    double[] at(int row,int[] cols,double value){
      if(type==null)return null;
      for(int col:cols){
        if(row>=type.rows()||col>=type.columns())continue;int t=type.get(row,col);if(t<1||t>4)continue;
        double a=of(0,row,col),b=of(1,row,col),c=of(2,row,col),centre=t==3?b:t==4?(a+b)/2:a;
        double k=centre==0?0:value/centre;if(Math.abs(Math.abs(k)-1)<1e-9)k=Math.signum(k);
        // The limits of a uniform distribution do not say where between them the value lay.
        if(t==4&&Math.abs(k)!=1){var in=value>=a&&value<=b?1:-value>=a&&-value<=b?-1:0;k=in;if(in!=0)counts[1]++;}else if(Math.abs(k)==1)counts[0]++;else if(k!=0)counts[1]++;
        if(k==0||!Double.isFinite(k)){counts[2]++;return null;}
        if(t==1)return new double[]{t,a*k,b,0};if(t==2)return new double[]{t,a*k,b*Math.abs(k),0};
        if(t==3)return k>0?new double[]{t,a*k,b*k,c*k}:new double[]{t,c*k,b*k,a*k};
        return k>0?new double[]{t,a*k,b*k,0}:new double[]{t,b*k,a*k,0};
      }
      return null;
    }
    static void put(JsonObject e,double[] d){
      if(d==null)return;var o=new JsonObject();o.addProperty("@type","Uncertainty");o.addProperty("distributionType",List.of("LOG_NORMAL_DISTRIBUTION","NORMAL_DISTRIBUTION","TRIANGLE_DISTRIBUTION","UNIFORM_DISTRIBUTION").get((int)d[0]-1));
      var names=List.of(List.of("geomMean","geomSd"),List.of("mean","sd"),List.of("minimum","mode","maximum"),List.of("minimum","maximum")).get((int)d[0]-1);for(int i=0;i<names.size();i++)o.addProperty(names.get(i),d[i+1]);e.add("uncertainty",o);
    }
    static org.openlca.core.model.Uncertainty model(double[] d){
      if(d==null)return null;
      return switch((int)d[0]){case 1->org.openlca.core.model.Uncertainty.logNormal(d[1],d[2]);case 2->org.openlca.core.model.Uncertainty.normal(d[1],d[2]);case 3->org.openlca.core.model.Uncertainty.triangle(d[1],d[2],d[3]);default->org.openlca.core.model.Uncertainty.uniform(d[1],d[2]);};
    }
  }
  final Map<String,int[]> spreads=new TreeMap<>();final Map<String,Library> opened=new HashMap<>();
  Spread spread(Library lib,String matrix){return new Spread(lib,matrix,spreads.computeIfAbsent(lib.name(),k->new int[3]));}
  // What came out of each library, for the record of the database.
  void report(){
    spreads.forEach((name,n)->{var lib=opened.get(name);var info=lib.getInfo();var o=new JsonObject();o.addProperty("name",name);if(info.description()!=null&&!info.description().isBlank())o.addProperty("description",info.description());o.add("needs",gson.toJsonTree(info.dependencies()));o.addProperty("regional",info.isRegionalized());o.addProperty("kept",n[0]);o.addProperty("fitted",n[1]);o.addProperty("left",n[2]);line("library",o);});
  }

  // ---- openLCA libraries hold their processes and methods as matrices. They become ordinary processes and methods here.
  LibraryDir shelf(){
    var dir=LibraryDir.of(work.resolve("libraries").toFile());progress("unpack",0,0);
    for(var f:libraries){
      var info=LibraryPackage.getInfo(f.toFile());if(info==null)throw new Stop("\""+f.getFileName()+"\" is damaged or not complete");
      // The names become folders.
      for(var name:Stream.concat(Stream.of(info.name()),info.dependencies().stream()).toList())if(name==null||name.isBlank()||name.matches(".*[/\\\\:].*|\\.+"))throw new Stop("This archive holds a file name that is not allowed");
      LibraryPackage.unzip(f.toFile(),dir);
    }
    return dir;
  }
  void resolve(IDatabase db,Collection<String> names){
    var dir=shelf();var open=new LinkedHashSet<Library>();var missing=new TreeSet<String>();
    for(var name:names){var lib=dir.getLibrary(name);if(lib.isEmpty()||!whole(lib.get()))missing.add(name);else open.add(lib.get());}
    if(!missing.isEmpty())throw new Stop("This database uses the openLCA library "+String.join(", ",missing)+". Choose the library package (.zip) together with the database, so that no data is missing");
    check(open);
    for(var lib:open)readers.put(lib.name(),org.openlca.core.library.reader.LibReader.of(lib,db).create());
    db.clearCache();
  }
  // The matrices of each library in use, and the flows and places met so far.
  final Map<String,org.openlca.core.library.reader.LibReader> readers=new HashMap<>();
  final Map<Long,org.openlca.core.model.Flow> flows=new ConcurrentHashMap<>();final Map<Long,org.openlca.core.model.Location> places=new ConcurrentHashMap<>();
  final Map<String,Spread> unsure=new HashMap<>();
  synchronized Spread unsure(String lib,String matrix){return unsure.computeIfAbsent(lib+"|"+matrix,k->spread(opened.get(lib),matrix));}
  // openLCA has a function for this too, but in 2.7.1 it leaves out credits, and it reads every flow again for every process.
  void fill(IDatabase db,RootEntity x){
    var reader=x.library==null?null:readers.get(x.library);if(reader==null)return;
    if(x instanceof org.openlca.core.model.ImpactCategory i&&i.impactFactors.isEmpty())synchronized(reader){
      Libraries.fillFactorsOf(db,reader,i);var envi=reader.enviIndex();var row=reader.impactIndex()==null?-1:reader.impactIndex().of(org.openlca.core.model.descriptors.Descriptor.of(i));var unsure=unsure(x.library,"C");
      if(envi!=null&&row>=0&&unsure.type!=null)for(var f:i.impactFactors){if(f.flow==null)continue;int c=envi.of(org.openlca.core.model.descriptors.Descriptor.of(f.flow),f.location==null?null:org.openlca.core.model.descriptors.Descriptor.of(f.location));if(c>=0)f.uncertainty=Spread.model(unsure.at(row,new int[]{c},f.value));}
    }
    if(x instanceof org.openlca.core.model.Process p){
      var index=reader.techIndex();if(index==null)return;var envi=reader.enviIndex();
      var made=p.exchanges.stream().filter(e->e.flow!=null&&e.isInput==(e.flow.flowType==org.openlca.core.model.FlowType.WASTE_FLOW)&&e.flow.flowType!=org.openlca.core.model.FlowType.ELEMENTARY_FLOW)
        .map(e->index.of(org.openlca.core.matrix.index.TechFlow.of(p,e.flow))).filter(c->c>=0).distinct().mapToInt(c->c).toArray();if(made.length==0)return;
      var tech=new double[made.length][];var direct=new double[made.length][];synchronized(reader){for(int i=0;i<made.length;i++){tech[i]=reader.columnOf(LibMatrix.A,made[i]);direct[i]=reader.columnOf(LibMatrix.B,made[i]);}}
      var own=new HashSet<Integer>();for(int c:made)own.add(c);
      each(tech,(r,sum,shares)->{
        // A credit is an input with a negative amount.
        if(own.contains(r))return;var from=index.at(r);var e=add(db,p,from.flowId(),!from.isWaste(),from.isWaste()?sum:-sum);e.defaultProviderId=from.providerId();e.uncertainty=draw(unsure(x.library,"A"),r,made,e.amount);share(p,index,made,e,shares);
      });
      if(envi!=null)each(direct,(r,sum,shares)->{
        var f=envi.at(r);var e=add(db,p,f.flow().id,f.isInput(),f.isInput()?-sum:sum);e.uncertainty=draw(unsure(x.library,"B"),r,made,e.amount);share(p,index,made,e,shares);
        if(f.location()!=null)e.location=places.computeIfAbsent(f.location().id,id->db.get(org.openlca.core.model.Location.class,id));
      });
      if(made.length>1)p.defaultAllocationMethod=org.openlca.core.model.AllocationMethod.CAUSAL;
      var costs=reader.hasCostData()?reader.costs():null;
      if(costs!=null&&made.length==1&&costs[made[0]]!=0&&p.quantitativeReference!=null){p.quantitativeReference.costs=-costs[made[0]];p.quantitativeReference.currency=new CurrencyDao(db).getReferenceCurrency();}
    }
  }
  static org.openlca.core.model.Uncertainty draw(Spread s,int row,int[] cols,double value){synchronized(s.counts){return Spread.model(s.at(row,cols,value));}}
  // A process with several products has one column for each. Together they are one process with a causal share for each product.
  interface Entry{void take(int row,double sum,double[] shares);}
  static void each(double[][] columns,Entry to){
    int k=columns.length;if(k==0||columns[0]==null)return;
    for(int r=0;r<columns[0].length;r++){
      if(k==1){if(columns[0][r]!=0)to.take(r,columns[0][r],null);continue;}
      double sum=0,size=0;for(var c:columns){sum+=c[r];size+=Math.abs(c[r]);}if(size==0)continue;
      var shares=new double[k];
      if(Math.abs(sum)>size*1e-6){for(int i=0;i<k;i++)shares[i]=columns[i][r]/sum;to.take(r,sum,shares);}
      // Shares that cancel out stay apart.
      else for(int i=0;i<k;i++)if(columns[i][r]!=0){var one=new double[k];one[i]=1;to.take(r,columns[i][r],one);}
    }
  }
  static void share(org.openlca.core.model.Process p,org.openlca.core.matrix.index.TechIndex index,int[] made,org.openlca.core.model.Exchange e,double[] shares){
    if(shares!=null)for(int i=0;i<made.length;i++){var a=new org.openlca.core.model.AllocationFactor();a.method=org.openlca.core.model.AllocationMethod.CAUSAL;a.productId=index.at(made[i]).flowId();a.exchange=e;a.value=shares[i];p.allocationFactors.add(a);}
  }
  org.openlca.core.model.Exchange add(IDatabase db,org.openlca.core.model.Process p,long flow,boolean input,double amount){
    var f=flows.computeIfAbsent(flow,id->db.get(org.openlca.core.model.Flow.class,id));
    var e=input?org.openlca.core.model.Exchange.input(f,amount):org.openlca.core.model.Exchange.output(f,amount);e.internalId=++p.lastInternalId;p.exchanges.add(e);return e;
  }
  void check(Collection<Library> libs){
    var wrong=new ArrayList<String>();for(var l:libs){opened.put(l.name(),l);spreads.computeIfAbsent(l.name(),k->new int[3]);try{check(l);}catch(Stop e){wrong.add(e.getMessage());}}
    if(!wrong.isEmpty())throw new Stop(String.join(". ",wrong));
  }
  // Unpacking makes an empty folder for a library that is needed and not there.
  static boolean whole(Library lib){return new File(lib.folder(),"meta.zip").exists();}
  static boolean has(Library lib,String matrix){return Stream.of(".npy",".npz").anyMatch(e->new File(lib.folder(),matrix+e).exists());}
  void check(Library lib){
    var files=lib.folder().list();if(files!=null&&Stream.of(files).anyMatch(n->n.endsWith(".enc")))throw new Stop("The openLCA library "+lib.name()+" is encrypted and can only be read by openLCA itself");
    if(!has(lib,"A")&&has(lib,"INV"))throw new Stop("The openLCA library "+lib.name()+" holds only total results of its processes, not their inputs");
  }
  interface Columns{double[] at(int c);}
  static Columns columns(Library lib,LibMatrix m){
    if(new File(lib.folder(),m.name()+".npy").exists())return c->m.readColumnFrom(lib,c).orElseThrow();
    var all=m.readFrom(lib).orElse(null);return all==null?null:all::getColumn;
  }
  static String id(JsonObject o,String key){return o!=null&&o.has(key)&&o.get(key).isJsonObject()&&o.getAsJsonObject(key).has("@id")?o.getAsJsonObject(key).get("@id").getAsString():null;}
  static JsonObject link(String type,JsonObject o){var r=new JsonObject();r.addProperty("@type",type);r.add("@id",o.get("@id"));r.add("name",o.get("name"));return r;}
  static JsonObject main(JsonObject o,String list,String flag){
    if(o!=null&&o.has(list))for(var x:o.getAsJsonArray(list)){var e=x.getAsJsonObject();if(e.has(flag)&&e.get(flag).getAsBoolean())return e;}
    return null;
  }
  // Without a database of openLCA in between, which would take minutes for a library the size of ecoinvent.
  final Set<String> wanted=new TreeSet<>();
  void alone()throws Exception{
    line("found","library");var libs=shelf().getLibraries().stream().filter(Convert::whole).toList();check(libs);
    var absent=new TreeSet<String>();for(var l:libs)for(var d:l.getInfo().dependencies())if(libs.stream().noneMatch(x->x.name().equals(d)))absent.add(l.name()+" needs the library "+d);
    var other=wanted.stream().filter(w->libs.stream().noneMatch(x->x.name().equals(w))).toList();
    if(!other.isEmpty())throw new Stop("This package uses the openLCA library "+String.join(", ",other)+", which is not among the chosen files. Another version has other processes, so it cannot take its place");
    if(!absent.isEmpty())throw new Stop("The openLCA library "+String.join("; ",absent)+". Choose the packages together");
    var known=new HashMap<String,JsonObject>();var seen=new HashSet<String>();var zips=new ArrayList<ZipFile>();
    try{
      int total=0,n=0;var by=new ArrayList<Map<ModelType,List<java.util.zip.ZipEntry>>>();
      for(var l:libs){
        var zip=new ZipFile(l.getJsonZip());zips.add(zip);var m=new EnumMap<ModelType,List<java.util.zip.ZipEntry>>(ModelType.class);by.add(m);
        for(var e:zip.stream().toList()){var parts=e.getName().split("/");if(parts.length!=2||!parts[1].endsWith(".json"))continue;var t=ModelPath.typeOf(parts[0]);if(t.isPresent()&&t.get()!=ModelType.CATEGORY){m.computeIfAbsent(t.get(),k->new ArrayList<>()).add(e);total++;}}
      }
      for(var t:order)for(int i=0;i<libs.size();i++){
        if(!by.get(i).containsKey(t))continue;
        var fill=t==ModelType.PROCESS?exchanges(libs.get(i),known):t==ModelType.IMPACT_CATEGORY?factors(libs.get(i),known):null;
        for(var e:by.get(i).get(t)){
          var o=json(zips.get(i),e);var id=o.get("@id").getAsString();progress("write",++n,total);if(!seen.add(t+id))continue;
          o.remove("@context");o.remove("library");o.addProperty("@type",t.getModelClass().getSimpleName());
          if(t==ModelType.UNIT_GROUP||t==ModelType.FLOW_PROPERTY||t==ModelType.FLOW)known.put(id,o);
          if(t==ModelType.CURRENCY&&id.equals(id(o,"refCurrency")))known.put("currency",o);
          if(fill!=null)fill.accept(o);
          line("object",o);
        }
      }
    }finally{for(var z:zips)z.close();}
  }
  // An amount in the reference unit of a flow.
  static JsonObject amount(Map<String,JsonObject> known,String flow,String key,double value){
    var f=known.get(flow);var main=main(f,"flowProperties","isRefFlowProperty");if(main==null)main=f!=null&&f.has("flowProperties")&&!f.getAsJsonArray("flowProperties").isEmpty()?f.getAsJsonArray("flowProperties").get(0).getAsJsonObject():null;
    var property=known.get(String.valueOf(id(main,"flowProperty")));var unit=main(property==null?null:known.get(id(property,"unitGroup")),"units","isRefUnit");
    if(unit==null)throw new Stop("A flow of this openLCA library has no unit");
    var o=new JsonObject();var r=link("Flow",f);r.add("flowType",f.get("flowType"));o.add("flow",r);o.add("flowProperty",link("FlowProperty",property));o.add("unit",link("Unit",unit));o.addProperty(key,value);return o;
  }
  static JsonObject place(String id,String name){var o=new JsonObject();o.addProperty("@type","Location");o.addProperty("@id",id);o.addProperty("name",name);return o;}
  static boolean waste(Map<String,JsonObject> known,String flow){var f=known.get(flow);return f!=null&&f.has("flowType")&&f.get("flowType").getAsString().equals("WASTE_FLOW");}
  Consumer<JsonObject> exchanges(Library lib,Map<String,JsonObject> known){
    var index=org.openlca.core.matrix.io.index.IxTechIndex.readFromDir(lib.folder()).items();var envi=org.openlca.core.matrix.io.index.IxEnviIndex.readFromDir(lib.folder()).items();
    var unsureA=spread(lib,"A");var unsureB=spread(lib,"B");var tech=columns(lib,LibMatrix.A);var direct=columns(lib,LibMatrix.B);var costs=lib.getCosts().orElse(null);var at=new HashMap<String,List<Integer>>();for(int i=0;i<index.size();i++)at.computeIfAbsent(index.get(i).provider().id(),k->new ArrayList<>()).add(i);
    return o->{
      var made=at.get(o.get("@id").getAsString());if(made==null)return;var all=made.stream().mapToInt(i->i).toArray();
      var list=o.has("exchanges")?o.getAsJsonArray("exchanges"):new JsonArray();o.add("exchanges",list);int[] last={0};for(var e:list)if(e.getAsJsonObject().has("internalId"))last[0]=Math.max(last[0],e.getAsJsonObject().get("internalId").getAsInt());
      var shared=new JsonArray();
      BiConsumer<JsonObject,double[]> put=(e,shares)->{
        e.addProperty("internalId",++last[0]);list.add(e);
        if(shares!=null)for(int i=0;i<shares.length;i++){var a=new JsonObject();a.addProperty("allocationType","CAUSAL_ALLOCATION");a.add("product",link("Flow",known.get(index.get(made.get(i)).flow().id())));a.addProperty("value",shares[i]);var x=new JsonObject();x.addProperty("internalId",last[0]);a.add("exchange",x);shared.add(a);}
      };
      each(made.stream().map(c->tech==null?null:tech.at(c)).toArray(double[][]::new),(r,sum,shares)->{
        // A credit is an input with a negative amount.
        if(made.contains(r))return;var from=index.get(r);boolean waste=waste(known,from.flow().id());var e=amount(known,from.flow().id(),"amount",waste?sum:-sum);
        var p=place(from.provider().id(),from.provider().name());p.addProperty("@type","Process");e.add("defaultProvider",p);e.addProperty("isInput",!waste);Spread.put(e,unsureA.at(r,all,waste?sum:-sum));put.accept(e,shares);
      });
      each(made.stream().map(c->direct==null?null:direct.at(c)).toArray(double[][]::new),(r,sum,shares)->{
        var f=envi.get(r);var e=amount(known,f.flow().id(),"amount",f.isInput()?-sum:sum);e.addProperty("isInput",f.isInput());Spread.put(e,unsureB.at(r,all,f.isInput()?-sum:sum));
        if(!f.location().isEmpty())e.add("location",place(f.location().id(),f.location().name()));put.accept(e,shares);
      });
      o.addProperty("lastInternalId",last[0]);if(!shared.isEmpty()){o.add("allocationFactors",shared);o.addProperty("defaultAllocationMethod","CAUSAL_ALLOCATION");}
      var main=main(o,"exchanges","isQuantitativeReference");
      if(costs!=null&&made.size()==1&&costs[made.get(0)]!=0&&main!=null&&known.containsKey("currency")){main.addProperty("costValue",-costs[made.get(0)]);main.add("currency",link("Currency",known.get("currency")));}
    };
  }
  Consumer<JsonObject> factors(Library lib,Map<String,JsonObject> known){
    var index=org.openlca.core.matrix.io.index.IxImpactIndex.readFromDir(lib.folder()).items();var envi=org.openlca.core.matrix.io.index.IxEnviIndex.readFromDir(lib.folder()).items();
    var unsure=spread(lib,"C");var all=LibMatrix.C.readFrom(lib).orElse(null);var at=new HashMap<String,Integer>();for(int i=0;i<index.size();i++)at.put(index.get(i).impact().id(),i);
    return o->{
      var row=at.get(o.get("@id").getAsString());if(row==null||all==null)return;
      var list=new JsonArray();var values=all.getRow(row);var direction=o.has("direction")?o.get("direction").getAsString():null;
      for(int c=0;c<values.length;c++)if(values[c]!=0){
        var f=envi.get(c);double v=(direction==null?f.isInput():direction.equals("INPUT"))?-values[c]:values[c];var x=amount(known,f.flow().id(),"value",v);Spread.put(x,unsure.at(row,new int[]{c},v));
        if(!f.location().isEmpty())x.add("location",place(f.location().id(),f.location().name()));list.add(x);
      }
      o.add("impactFactors",list);
    };
  }

  // ---- openLCA JSON-LD
  void jsonld(Path file)throws Exception{
    try(var zip=new ZipFile(file.toFile())){
      int version=1;boolean uses=false;
      for(var name:List.of("olca-schema.json","openlca.json")){
        var e=zip.getEntry(name);if(e==null)continue;
        var o=json(zip,e);for(var key:List.of("version","schemaVersion"))if(o.has(key)&&o.get(key).isJsonPrimitive())version=Math.max(version,o.get(key).getAsInt());
        if(o.has("libraries")&&o.get("libraries").isJsonArray())for(var x:o.getAsJsonArray("libraries")){uses=true;wanted.add(x.isJsonObject()?x.getAsJsonObject().get("id").getAsString():x.getAsString());}
      }
      line("found","jsonld","version",version);
      if(version>SchemaVersion.CURRENT)throw new Stop("This package comes from a newer openLCA version than this program can read");
      if(uses){
        if(libraries.isEmpty())throw new Stop("This package uses openLCA libraries. Choose the library packages (.zip) together with it, so that no data is missing");
        if(!mixed){alone();mixed=true;}
      }
      if(version<2){
        // openLCA itself brings the format of openLCA 1 up to date.
        try(var db=new Derby(work.resolve("package"+extracted++).toFile());var store=ZipStore.open(file.toFile())){progress("upgrade",0,0);new JsonImport(store,db).run();write(db);}
        return;
      }
      var by=new EnumMap<ModelType,List<java.util.zip.ZipEntry>>(ModelType.class);int total=0,n=0;
      for(var e:zip.stream().toList()){
        var parts=e.getName().split("/");if(parts.length!=2||!parts[1].endsWith(".json"))continue;
        var type=ModelPath.typeOf(parts[0]);if(type.isPresent()&&type.get()!=ModelType.CATEGORY){by.computeIfAbsent(type.get(),k->new ArrayList<>()).add(e);total++;}
      }
      for(var t:order)for(var e:by.getOrDefault(t,List.of())){
        var o=json(zip,e);if(!o.has("@id")||!e.getName().endsWith("/"+o.get("@id").getAsString()+".json"))throw new Stop(e.getName()+" does not match its ID");
        o.remove("@context");o.addProperty("@type",t.getModelClass().getSimpleName());line("object",o);progress("write",++n,total);
      }
      if(n==0)throw new Stop("This package holds no data");
      for(var e:zip.stream().filter(e->!e.isDirectory()).toList()){
        var parts=e.getName().split("/");if(parts.length!=4||!parts[0].equals("bin")||!parts[1].equals("sources")&&!parts[1].equals("product_systems"))continue;
        var to=Files.createDirectories(work.resolve("beside")).resolve("f"+extracted++);try(var in=zip.getInputStream(e)){Files.copy(in,to);}beside(parts[1],parts[2],parts[3],to);
      }
    }
  }
  static JsonObject json(ZipFile zip,java.util.zip.ZipEntry e){
    try(var in=zip.getInputStream(e)){return JsonParser.parseString(new String(in.readAllBytes(),StandardCharsets.UTF_8)).getAsJsonObject();}
    catch(IOException|RuntimeException x){throw new Stop("Cannot read "+e.getName());}
  }

  // ---- ecoSpold and ILCD go through an empty openLCA database, as they do in openLCA
  void imported(Path units)throws Exception{
    try(var db=new Derby(work.resolve("import").toFile())){
      var store=new MemStore();
      for(var e:JsonParser.parseString(Files.readString(units)).getAsJsonArray()){var o=e.getAsJsonObject();store.put(o.get("@type").getAsString().equals("UnitGroup")?ModelType.UNIT_GROUP:ModelType.FLOW_PROPERTY,o);}
      new JsonImport(store,db).run();
      // ILCD first: it brings the most complete flow data.
      ilcd(db);ecospold1(db);ecospold2(db);simapro(db);excel(db);
      if(db.getDescriptors(org.openlca.core.model.Process.class).isEmpty()&&db.getDescriptors(org.openlca.core.model.ImpactMethod.class).isEmpty()&&db.getDescriptors(org.openlca.core.model.ImpactCategory.class).isEmpty()&&db.getDescriptors(org.openlca.core.model.Flow.class).isEmpty())
        throw new Stop("No process, flow or impact method could be read from these files"+(problems.isEmpty()?"":": "+problems.keySet().iterator().next()));
      write(db);
    }
  }
  void follow(ImportLog log,int total){
    var n=new AtomicInteger();progress("import",0,total);
    log.listen(m->{
      if(m.state()==ImportLog.State.IMPORTED&&m.hasDescriptor()&&m.descriptor().type==ModelType.PROCESS)progress("import",Math.min(n.incrementAndGet(),total),total);
      // Units that are not known beforehand are made from the file, and data sets left out are counted afterwards.
      if((m.isError()||m.isWarning())&&m.hasMessage()&&!m.message().startsWith("no unit or property found")&&!m.message().startsWith("invalid data set"))synchronized(problems){if(problems.size()<200||problems.containsKey(m.message()))problems.merge(m.message(),1,Integer::sum);}
    });
  }
  File[] files(Kind kind,String extension)throws IOException{
    var all=new ArrayList<>(zips.getOrDefault(kind,List.of()));
    var dir=work.resolve("loose-"+kind);int n=0;
    for(var l:loose)if(l.kind==kind){
      if(l.file.toString().toLowerCase(Locale.ROOT).endsWith(extension))all.add(l.file.toFile());
      else{Files.createDirectories(dir);all.add(Files.copy(l.file,dir.resolve(n+++extension)).toFile());}
    }
    return all.toArray(File[]::new);
  }
  int count(Kind kind,String extension)throws IOException{
    int n=0;for(var l:loose)if(l.kind==kind)n++;
    for(var f:zips.getOrDefault(kind,List.of()))try(var z=new ZipFile(f)){n+=(int)z.stream().filter(e->{var s=e.getName().toLowerCase(Locale.ROOT);return s.endsWith(extension)&&(kind!=Kind.ILCD||inFolder(s,"processes"));}).count();}
    return n;
  }
  void ecospold1(IDatabase db)throws Exception{
    var files=files(Kind.ES1,".xml");if(files.length==0)return;line("found","ecospold1");
    var imp=new org.openlca.io.ecospold1.input.EcoSpold1Import(new org.openlca.io.ecospold1.input.ImportConfig(db));
    imp.setFiles(files);follow(imp.log(),count(Kind.ES1,".xml"));imp.run();
  }
  void ecospold2(IDatabase db)throws Exception{
    var files=files(Kind.ES2,".spold");if(files.length==0)return;line("found","ecospold2");
    // Settings that openLCA recommends for ecoinvent 3: formulas there use functions openLCA does not have, and the calculated amounts are complete.
    var config=new org.openlca.io.ecospold2.input.ImportConfig(db);config.withParameters=false;config.withParameterFormulas=false;config.skipNullExchanges=true;
    var imp=new org.openlca.io.ecospold2.input.EcoSpold2Import(config);
    int total=count(Kind.ES2,".spold"),before=processes(db);imp.setFiles(files);follow(imp.log(),total);imp.run();missing(db,before,total);
    new org.openlca.io.ecospold2.input.MethodImport(files,db).run();
  }
  void ilcd(IDatabase db)throws Exception{
    var sources=new ArrayList<File>(zips.getOrDefault(Kind.ILCD,List.of()));
    var sorted=loose.stream().filter(l->l.kind==Kind.ILCD).toList();
    if(!sorted.isEmpty()){
      var zip=work.resolve("ilcd.zip");
      try(var z=new java.util.zip.ZipOutputStream(new BufferedOutputStream(Files.newOutputStream(zip)))){
        z.setLevel(1);var names=new HashSet<String>();
        for(var l:sorted){
          // Other data sets find a file by the ID in its name.
          var name="ILCD/"+l.folder+"/"+uuid(l.file)+".xml";if(!names.add(name))continue;
          z.putNextEntry(new java.util.zip.ZipEntry(name));Files.copy(l.file,z);z.closeEntry();
        }
      }
      sources.add(zip.toFile());
    }
    if(sources.isEmpty())return;line("found","ilcd");
    int total=count(Kind.ILCD,".xml")-sorted.size()+(int)sorted.stream().filter(l->l.folder.equals("processes")).count(),before=processes(db);
    for(var f:sources)try(var store=new org.openlca.ilcd.io.ZipStore(f)){
      var imp=org.openlca.io.ilcd.input.Import.of(store,db).withAllFlows(true).withPreferredLanguage("en");follow(imp.log(),total);imp.run();
    }
    missing(db,before,total);
  }
  // ILCD keeps product declarations as processes too.
  static int processes(IDatabase db){return db.getDescriptors(org.openlca.core.model.Process.class).size()+db.getDescriptors(org.openlca.core.model.Epd.class).size();}
  // The readers skip a data set that they cannot read. The person must know.
  void missing(IDatabase db,int before,int total){
    int n=total-(processes(db)-before);if(n>0)problems.merge("Process data sets in the file that could not be imported",n,Integer::sum);
  }
  void simapro(IDatabase db)throws Exception{
    var files=loose.stream().filter(l->l.kind==Kind.CSV).map(l->l.file.toFile()).toArray(File[]::new);if(files.length==0)return;line("found","simapro");
    // Without flow mappings, files read together share their flows.
    var imp=new org.openlca.io.simapro.csv.input.SimaProCsvImport(db,files).unrollWasteScenarios(true);
    follow(imp.log(),0);imp.run();
  }
  void excel(IDatabase db)throws Exception{
    var files=loose.stream().filter(l->l.kind==Kind.XLSX).map(l->l.file.toFile()).toArray(File[]::new);if(files.length==0)return;line("found","excel");
    int before=processes(db),n=0;var imp=org.openlca.io.xls.process.XlsProcessReader.of(db);follow(imp.log(),files.length);
    for(var f:files){
      try{imp.sync(f);}catch(RuntimeException e){synchronized(problems){problems.merge("\""+f.getName()+"\" is not an openLCA process file",1,Integer::sum);}}
      progress("import",++n,files.length);
    }
    missing(db,before,files.length);
  }
  static String uuid(Path file)throws Exception{
    try(var in=new BufferedInputStream(Files.newInputStream(file))){
      var r=xml().createXMLStreamReader(in);
      while(r.hasNext())if(r.next()==XMLStreamConstants.START_ELEMENT&&r.getLocalName().equals("UUID"))return r.getElementText().trim().replaceAll("[^\\w-]","");
    }catch(XMLStreamException e){}
    return file.getFileName().toString().replaceAll("\\.[^.]*$","");
  }

  // ---- Everything in the database, in an order in which each object finds what it refers to
  static final ModelType[] order={ModelType.LOCATION,ModelType.UNIT_GROUP,ModelType.FLOW_PROPERTY,ModelType.CURRENCY,ModelType.SOURCE,ModelType.ACTOR,ModelType.DQ_SYSTEM,ModelType.SOCIAL_INDICATOR,
    ModelType.FLOW,ModelType.PARAMETER,ModelType.PROCESS,ModelType.IMPACT_CATEGORY,ModelType.IMPACT_METHOD,ModelType.PRODUCT_SYSTEM,ModelType.PROJECT,ModelType.RESULT,ModelType.EPD};
  void write(IDatabase db)throws Exception{
    db.clearCache();
    var ids=new EnumMap<ModelType,long[]>(ModelType.class);int total=0;
    for(var t:order){
      // Parameters of processes and impact categories are written with their owners.
      var list=t==ModelType.PARAMETER?new ParameterDao(db).getGlobalDescriptors():db.getDescriptors(t.getModelClass());
      var a=list.stream().mapToLong(d->d.id).toArray();ids.put(t,a);total+=a.length;}
    int threads=Math.max(1,Math.min(4,Runtime.getRuntime().availableProcessors()-1)),all=total;
    var done=new AtomicInteger();progress("write",0,total);
    JsonStoreWriter sink=new JsonStoreWriter(){
      public void put(ModelType t,JsonObject o){o.remove("@context");line("object",o);}
      public void put(String path,byte[] data){}
    };
    try(var pool=Executors.newFixedThreadPool(threads)){
      var exports=new ConcurrentLinkedQueue<JsonExport>();
      for(int i=0;i<threads;i++)exports.add(new JsonExport(db,sink).withReferences(false).skipExternalFiles(true));
      for(var t:order){
        var jobs=new ArrayList<Future<?>>();var a=ids.get(t);
        // A product system can have half a million links and take gigabytes while it is written, so they come one at a time.
        int step=t==ModelType.PRODUCT_SYSTEM?a.length:50;
        for(int from=0;from<a.length;from+=step){
          int start=from,end=Math.min(a.length,from+step);
          jobs.add(pool.submit(()->{
            var export=exports.poll();
            try{for(int i=start;i<end;i++){one(db,export,t,a[i]);progress("write",done.incrementAndGet(),all);}}
            finally{exports.add(export);}
            return null;
          }));
        }
        for(var j:jobs)try{j.get();}catch(ExecutionException e){pool.shutdownNow();if(e.getCause() instanceof Error x)throw x;throw (Exception)e.getCause();}
        db.clearCache();
      }
    }
    var beside=db.getFileStorageLocation();if(beside!=null)beside(beside.toPath());
  }
  // Files that openLCA keeps next to its tables: what is attached to sources, and where the boxes of a diagram stand.
  void beside(Path folder)throws IOException{
    for(var kind:List.of("sources","product_systems")){
      var at=folder.resolve(kind);if(!Files.isDirectory(at))continue;
      for(var f:list(at))if(f.getParent().getParent().equals(at))beside(kind,f.getParent().getFileName().toString(),f.getFileName().toString(),f);
    }
  }
  void beside(String kind,String id,String name,Path file)throws IOException{
    if(kind.equals("sources"))line("attached",id,"name",name,"path",file.toString().replace('\\','/'));
    else if(name.equals("layout.json"))try{line("layout",id,"data",JsonParser.parseString(Files.readString(file)));}catch(RuntimeException|java.nio.charset.CharacterCodingException e){problems.merge("The saved diagram of a product system could not be read",1,Integer::sum);}
  }
  void one(IDatabase db,JsonExport export,ModelType type,long id){
    RootEntity e=db.get(type.getModelClass(),id);
    if(e==null)return;
    fill(db,e);e.library=null;
    // The Excel import of openLCA gives global parameters no ID.
    if(e.refId==null||e.refId.isBlank())e.refId=org.openlca.util.KeyGen.get(type.name(),e.name==null?""+id:e.name);
    export.write(e,(message,entity)->{if(message.error!=null)throw new Stop("\""+(entity==null?type:entity.name)+"\" could not be read: "+message.error);});
  }

  // ---- From this app to other programs
  record Spot(long at,int length){}
  String name;
  void export(Path objects,Path result,String format)throws Exception{
    var extra=objects.resolveSibling("beside.ndjson");var beside=Files.exists(extra)?Files.readAllLines(extra):List.<String>of();
    if(format.equals("jsonld")){
      try(var in=Files.newBufferedReader(objects);var z=new java.util.zip.ZipOutputStream(new BufferedOutputStream(Files.newOutputStream(result)))){
        z.putNextEntry(new java.util.zip.ZipEntry("olca-schema.json"));z.write("{\"version\":2}".getBytes());z.closeEntry();
        z.putNextEntry(new java.util.zip.ZipEntry("openlca.json"));z.write("{\"schemaVersion\":2}".getBytes());z.closeEntry();
        int n=0;
        for(String text;(text=in.readLine())!=null;){
          var o=JsonParser.parseString(text).getAsJsonObject();var type=Stream.of(order).filter(t->t.getModelClass().getSimpleName().equals(o.get("@type").getAsString())).findFirst().orElseThrow();
          z.putNextEntry(new java.util.zip.ZipEntry(ModelPath.jsonOf(type,o.get("@id").getAsString())));z.write(text.getBytes(StandardCharsets.UTF_8));z.closeEntry();progress("write",++n,0);
        }
        add(z,beside);
      }
      return;
    }
    // All objects can be larger than the memory, so only their places in the file are kept.
    var spots=new EnumMap<ModelType,Map<String,Spot>>(ModelType.class);int total=0;
    progress("read",0,0);
    try(var in=new BufferedInputStream(Files.newInputStream(objects),1<<20)){
      long at=0;var line=new ByteArrayOutputStream();
      for(int b;(b=in.read())>=0;){
        if(b!='\n'){line.write(b);continue;}
        var o=JsonParser.parseString(line.toString(StandardCharsets.UTF_8)).getAsJsonObject();var type=o.get("@type").getAsString();
        for(var t:order)if(t.getModelClass().getSimpleName().equals(type)){spots.computeIfAbsent(t,k->new LinkedHashMap<>()).put(o.get("@id").getAsString(),new Spot(at,line.size()));total++;}
        at+=line.size()+1;line.reset();
      }
    }
    var folder=work.resolve("export");int all=total;
    try(var file=new RandomAccessFile(objects.toFile(),"r");var db=new Derby(folder.toFile())){
      var store=new JsonStoreReader(){
        public List<String> getRefIds(ModelType t){return new ArrayList<>(spots.getOrDefault(t,Map.of()).keySet());}
        public List<String> getFiles(String dir){return List.of();}
        public byte[] getBytes(String path){return null;}
        public JsonElement getJson(String path){return path.equals("openlca.json")?JsonParser.parseString("{\"schemaVersion\":2}"):null;}
        public JsonObject get(ModelType t,String id){
          var s=spots.getOrDefault(t,Map.of()).get(id);if(s==null)return null;
          try{var data=new byte[s.length];file.seek(s.at);file.readFully(data);return JsonParser.parseString(new String(data,StandardCharsets.UTF_8)).getAsJsonObject();}catch(IOException e){throw new UncheckedIOException(e);}
        }
      };
      var imp=new JsonImport(store,db);int n=0;
      for(var t:order)for(var id:store.getRefIds(t)){imp.run(t,id);progress("import",++n,all);}
      if(!format.equals("zolca"))other(db,result,format);
    }
    if(format.equals("zolca")){
      try{java.sql.DriverManager.getConnection("jdbc:derby:"+folder.toString().replace('\\','/')+";shutdown=true").close();}catch(java.sql.SQLException expected){}
      pack(folder,result,beside);
    }
  }
  void other(IDatabase db,Path result,String format)throws Exception{
    var processes=db.getDescriptors(org.openlca.core.model.Process.class);var methods=db.getDescriptors(org.openlca.core.model.ImpactMethod.class);
    int total=processes.size()+methods.size(),n=0;var to=Files.createDirectories(work.resolve("out"));
    switch(format){
      case "library"->{
        if(processes.isEmpty()&&methods.isEmpty())throw new Stop("This database has no processes to export");
        var folder=Files.createDirectories(work.resolve("libraries").resolve(name));progress("write",0,0);
        boolean[] places={false};NativeSql.on(db).query("select count(*) from tbl_impact_factors where f_location is not null",r->{places[0]=r.getLong(1)>0;return false;});
        new org.openlca.core.library.export.LibraryExport(db,folder.toFile()).withConfig(LibraryInfo.of(name).isRegionalized(places[0])).withAllocation(org.openlca.core.model.AllocationMethod.USE_DEFAULT).withUncertainties(true).withCosts(true).run();
        // The export reports its failures only in a log.
        if(!Files.exists(folder.resolve("library.json"))||!Files.exists(folder.resolve("meta.zip"))||!processes.isEmpty()&&!has(new Library(folder.toFile()),"A"))throw new Stop("The openLCA library could not be written");
        LibraryPackage.zip(new Library(folder.toFile()),result.toFile());return;
      }
      case "ecospold1"->{
        var config=org.openlca.io.ecospold1.output.EcoSpold1Export.of(db,to.toFile());var file=work.resolveSibling("flows.csv");
        if(Files.exists(file)){
          // The names of another flow list, such as the one of the Swiss BAFU. Every pair that fits nothing here is harmless.
          var map=org.openlca.core.io.maps.FlowMap.fromCsv(file.toFile());if(map.entries.stream().noneMatch(x->x.sourceFlowId()!=null&&x.targetFlowId()!=null&&x.targetFlowId().length()>20))throw new Stop("This file is no flow mapping of openLCA");
          var index=map.index();int used=0,of=0;
          for(var d:db.getDescriptors(org.openlca.core.model.Flow.class))if(((org.openlca.core.model.descriptors.FlowDescriptor)d).flowType==org.openlca.core.model.FlowType.ELEMENTARY_FLOW){of++;if(index.containsKey(d.refId))used++;}
          line("mapped",used,"of",of);config.withFlowMap(map);
        }
        try(var e=config.create().orElseThrow()){
          for(var d:processes){e.export(db.get(org.openlca.core.model.Process.class,d.id));progress("write",++n,total);}
          for(var d:methods){e.export(db.get(org.openlca.core.model.ImpactMethod.class,d.id));progress("write",++n,total);}
        }
      }
      case "ilcd"->{
        try(var store=new org.openlca.ilcd.io.ZipStore(result.toFile())){
          var e=new org.openlca.io.ilcd.output.Export(db,store);
          for(var d:processes){e.write(db.get(org.openlca.core.model.Process.class,d.id));progress("write",++n,total);}
          for(var d:methods){e.write(db.get(org.openlca.core.model.ImpactMethod.class,d.id));progress("write",++n,total);}
          for(var d:db.getDescriptors(org.openlca.core.model.ProductSystem.class))e.write(db.get(org.openlca.core.model.ProductSystem.class,d.id));
          for(var d:db.getDescriptors(org.openlca.core.model.Epd.class))e.write(db.get(org.openlca.core.model.Epd.class,d.id));
        }
        return;
      }
      case "simapro"->{
        progress("write",0,0);
        if(!processes.isEmpty())org.openlca.io.simapro.csv.output.SimaProExport.of(db,processes.stream().map(d->(org.openlca.core.model.descriptors.ProcessDescriptor)d).toList()).writeTo(to.resolve("processes.csv").toFile());
        if(!methods.isEmpty())new org.openlca.io.simapro.csv.output.MethodWriter(db,to.resolve("methods.csv").toFile()).write(methods.stream().map(d->(org.openlca.core.model.descriptors.ImpactMethodDescriptor)d).toList());
      }
      case "excel"->{
        var e=org.openlca.io.xls.process.XlsProcessWriter.of(db);
        for(var d:processes){e.write(db.get(org.openlca.core.model.Process.class,d.id),to.resolve((d.name==null?"":d.name.replaceAll("[^\\p{L}\\p{N}]+","_").replaceAll("^(.{60}).*","$1")+"_")+d.refId+".xlsx").toFile());progress("write",++n,processes.size());}
      }
      default->throw new Stop("Unknown format");
    }
    if(list(to).isEmpty())throw new Stop("This database has no processes to export");
    pack(to,result,List.of());
  }
  static void add(java.util.zip.ZipOutputStream z,List<String> beside)throws IOException{
    for(var m:beside){var o=JsonParser.parseString(m).getAsJsonObject();z.putNextEntry(new java.util.zip.ZipEntry(o.get("path").getAsString()));if(o.has("file"))Files.copy(Path.of(o.get("file").getAsString()),z);else z.write(o.get("text").getAsString().getBytes(StandardCharsets.UTF_8));z.closeEntry();}
  }
  static void pack(Path from,Path to,List<String> beside)throws IOException{
    var files=list(from).stream().filter(f->!f.toString().endsWith(".lck")).toList();int n=0;
    try(var z=new java.util.zip.ZipOutputStream(new BufferedOutputStream(Files.newOutputStream(to)))){
      z.setLevel(3);
      // Empty folders belong to a database too.
      try(var s=Files.walk(from)){for(var d:s.filter(Files::isDirectory).filter(d->!d.equals(from)).toList()){z.putNextEntry(new java.util.zip.ZipEntry(from.relativize(d).toString().replace('\\','/')+"/"));z.closeEntry();}}
      for(var f:files){z.putNextEntry(new java.util.zip.ZipEntry(from.relativize(f).toString().replace('\\','/')));Files.copy(f,z);z.closeEntry();progress("pack",++n,files.size());}
      add(z,beside);
    }
  }
}
