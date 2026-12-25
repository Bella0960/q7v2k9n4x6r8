import java.nio.file.*;
import javax.tools.*;
import java.net.*;
public class CheckText {
 public static void main(String[] args) throws Exception {
  Path tmp=Files.createTempDirectory("mao-native-text");
  JavaCompiler compiler=ToolProvider.getSystemJavaCompiler();
  if(compiler==null) throw new IllegalStateException("JDK compiler required");
  Path source=Path.of("android/qa-notification-delegation/src/main/java/com/maomao/directlaunch/qa/MaoNotificationText.java");
  if(compiler.run(null,null,null,"-d",tmp.toString(),source.toString())!=0) throw new AssertionError("compile");
  try (var loader=new URLClassLoader(new URL[]{tmp.toUri().toURL()})) {
    var cleaner=loader.loadClass("com.maomao.directlaunch.qa.MaoNotificationText").getDeclaredMethod("clean",CharSequence.class,int.class,String.class);
    cleaner.setAccessible(true);
    String[][] fixtures={
       {"沈朔","沈朔"},{"今天过得怎么样？","今天过得怎么样？"},{"こんにちは","こんにちは"},
       {"hello https://private.invalid/x hi","hello hi"},
       {"private.invalid","角色消息"},{"ｐｒｉｖａｔｅ．ｉｎｖａｌｉｄ","角色消息"},
       {"private.\u200binvalid","角色消息"},{"http://[::1]:1234","角色消息"},
       {"user@example.invalid","角色消息"},{"MAO-ABCDEFGHIJKL","角色消息"},
       {"今晚记得吃饭。","今晚记得吃饭。"},{"你好。世界","你好。世界"},{"private。invalid","角色消息"},{"10.0.0.1","角色消息"},
       {"","角色消息"},{"www.example.invalid","角色消息"}
    };
    for(var fixture:fixtures){
      var actual=cleaner.invoke(null,fixture[0],48,"角色消息");
      if(!fixture[1].equals(actual)) throw new AssertionError(fixture[0]+": "+actual);
    }
    var shortEmoji=cleaner.invoke(null,"🐱🐈🐾",2,"角色消息");
    if(!"🐱🐈".equals(shortEmoji))throw new AssertionError(shortEmoji);
    System.out.println("PASS native text: 17 cases, actual JVM compilation; no Android notification claim");
  }
 }
}
