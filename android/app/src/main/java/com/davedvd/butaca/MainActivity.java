package com.davedvd.butaca;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(GoogleDrivePlugin.class); // antes de super: ahí arranca el puente
        super.onCreate(savedInstanceState);
    }
}
